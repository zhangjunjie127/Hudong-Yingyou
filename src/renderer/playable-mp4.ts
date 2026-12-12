import { createFile, DataStream, MP4BoxBuffer, type Sample } from "mp4box";

export type ReadVideoRange = (
  start: number,
  end: number,
) => Promise<ArrayBuffer>;

const seconds = (sample: Sample) => sample.dts / sample.timescale;

/** Parse the MP4 sample index, even for older files with moov after mdat. */
export async function openMp4Segments(read: ReadVideoRange) {
  const file = createFile();
  let position = 0;
  // Compressed samples are fetched separately. Never parse an entire movie
  // just to decide whether this browser can play it progressively.
  for (let i = 0; i < 16 && !file.moov; i++) {
    const bytes = await read(position, position + 256 * 1024);
    const next = file.appendBuffer(
      MP4BoxBuffer.fromArrayBuffer(bytes, position),
    );
    if (!file.moov && (!Number.isSafeInteger(next) || next <= position))
      throw new Error("Invalid MP4 index");
    position = next;
  }
  if (!file.moov) throw new Error("MP4 index unavailable");
  const info = file.getInfo();
  const duration = info.duration / info.timescale;
  const tracks = [...info.videoTracks, ...info.audioTracks];
  if (
    info.isFragmented ||
    info.videoTracks.length !== 1 ||
    info.audioTracks.length > 1 ||
    !(duration > 0 && Number.isFinite(duration)) ||
    !tracks.every((t) => t.nb_samples && /^(avc[13]|mp4a)\./.test(t.codec))
  )
    throw new Error("Unsupported MP4 tracks");
  const mime =
    'video/mp4; codecs="' + tracks.map((t) => t.codec).join(",") + '"';
  const indexes = tracks.map((track) => {
    file.setSegmentOptions(track.id, null, {});
    return {
      id: track.id,
      samples: file.getTrackSamplesInfo(track.id),
      cursor: 0,
    };
  });
  const init = file.initializeSegmentation().buffer;
  const video = indexes[0]!;
  // A seek starts at an independently decodable frame. Subsequent requests
  // continue from the next sample, including audio crossing a frame boundary.
  async function segment(seek?: number) {
    if (seek !== undefined) {
      const start = video.samples.findLastIndex(
        (s) => s.is_sync && seconds(s) <= seek,
      );
      video.cursor = Math.max(0, start);
      const time = seconds(video.samples[video.cursor]!);
      for (const audio of indexes.slice(1))
        audio.cursor = Math.max(
          0,
          audio.samples.findLastIndex((s) => seconds(s) <= time),
        );
    }
    const first = video.samples[video.cursor];
    if (!first) throw new Error("No more video samples");
    const until = seconds(first) + (video.cursor === 0 ? 0.45 : 1.5);
    const end = seconds(video.samples.at(-1)!) < until;
    const groups = indexes
      .map((track) => {
        let low = Infinity,
          high = 0;
        const start = track.cursor;
        while (track.cursor < track.samples.length) {
          const sample = track.samples[track.cursor]!;
          if (!end && seconds(sample) >= until) break;
          low = Math.min(low, sample.offset);
          high = Math.max(high, sample.offset + sample.size);
          track.cursor++;
        }
        return {
          track,
          start,
          low,
          high,
          samples: track.samples.slice(start, track.cursor),
        };
      })
      .filter((g) => g.samples.length);
    const low = Math.min(...groups.map((g) => g.low)),
      high = Math.max(...groups.map((g) => g.high));
    const readSpan = async (low: number, high: number) => {
      if (
        !Number.isSafeInteger(low) ||
        low < 0 ||
        !Number.isSafeInteger(high) ||
        high <= low ||
        high - low > 16 * 1024 * 1024
      )
        throw new Error("Invalid MP4 sample range");
      const bytes = await read(low, high);
      if (bytes.byteLength !== high - low)
        throw new Error("Incomplete MP4 segment");
      return { low, bytes };
    };
    // Some camera files put all audio after the video instead of interleaving.
    const separate =
      high - low >
      groups.reduce((size, g) => size + g.high - g.low, 0) + 128 * 1024;
    const spans = separate
      ? await Promise.all(groups.map((g) => readSpan(g.low, g.high)))
      : [await readSpan(low, high)];
    const stream = new DataStream();
    for (const [i, { track, start, samples }] of groups.entries()) {
      const { bytes, low } = spans[separate ? i : 0]!;
      // MP4Box writes one moof + mdat per track. Supply an exact buffer per
      // sample so neither padding nor bytes from the other track are copied.
      for (const s of samples) {
        s.data = new Uint8Array(
          bytes.slice(s.offset - low, s.offset - low + s.size),
        );
        s.alreadyRead = s.size;
      }
      file.createFragment(track.id, start, track.cursor - 1, stream);
      for (const s of samples) {
        delete s.data;
        s.alreadyRead = 0;
      }
    }
    return { bytes: stream.buffer, end };
  }
  return { mime, duration, init, segment };
}
