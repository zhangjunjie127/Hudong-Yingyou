import { AudioBufferSource, BufferTarget, CanvasSource, Input, MP4, Mp4OutputFormat, Output, UrlSource, VideoSampleSink, WEBM } from "mediabunny";
import { BUTTON_SOUND_RATE as rate } from "../shared/playable-button-sound.js";
import type { PromptImage } from "../shared/contracts.js";
import { apiUrl, uploadLibraryAsset } from "./api.js";
import { audioBlock } from "./demo-video.js";

export const mediaUrl = (id: string) => apiUrl(`/library/assets/${encodeURIComponent(id)}/content`);

// A single contact sheet also works with image editors limited to one reference.
export async function referenceSheet(ids: string[], previous?: string): Promise<PromptImage> {
  const count = ids.length + Number(!!previous);
  const cols = Math.ceil(Math.sqrt(count));
  const size = Math.floor(2048 / cols);
  const canvas = document.createElement("canvas");
  canvas.width = size * cols;
  canvas.height = size * Math.ceil(count / cols);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#eee";
  ctx.fillRect(0,0,canvas.width,canvas.height);
  function draw(image: CanvasImageSource, width: number, height: number, index: number) {
    const scale = size / Math.max(width, height);
    ctx.drawImage(image, size*(index%cols)+(size-width*scale)/2, size*Math.floor(index/cols)+(size-height*scale)/2, width*scale, height*scale);
  }
  for (const [i,id] of ids.entries()) {
    const response = await fetch(mediaUrl(id));
    if (!response.ok) throw new Error("参考图已失效，请替换后再锁定");
    const image = await createImageBitmap(await response.blob());
    try { draw(image, image.width, image.height, i); } finally { image.close(); }
  }
  if (previous) {
    const input = new Input({source: new UrlSource(mediaUrl(previous)), formats:[MP4,WEBM]});
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error("无法读取上一镜头");
      const sample = await new VideoSampleSink(track).getSample(Math.max(0, (await input.computeDuration()) - 0.1));
      if (!sample) throw new Error("上一镜头缺少尾帧");
      try { draw(sample.toCanvasImageSource(), sample.displayWidth, sample.displayHeight, ids.length); }
      finally { sample.close(); }
    } finally { input.dispose(); }
  }
  return { mediaType:"image/jpeg", data:canvas.toDataURL("image/jpeg",0.92).split(",")[1]! };
}

export async function joinShots(parts: {id:string; seconds:number; duration:number}[], name:string, signal:AbortSignal) {
  signal.throwIfAborted();
  if (parts.length === 1 && parts[0]!.duration === parts[0]!.seconds) {
    const part = parts[0]!;
    const input = new Input({source:new UrlSource(mediaUrl(part.id)), formats:[MP4, WEBM]});
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error("镜头没有可用的视频轨道");
      const duration = await track.computeDuration() - await track.getFirstTimestamp();
      if (duration < part.seconds - 0.1) throw new Error("镜头时长不足，请重新生成");
      if (duration <= part.seconds + 0.1) return part.id;
    } finally { input.dispose(); }
  }
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const target = new BufferTarget();
  const output = new Output({format:new Mp4OutputFormat(), target});
  const audio = new AudioBufferSource({codec:"aac", bitrate:192000});
  const video = new CanvasSource(canvas, {codec:"avc", bitrate:16000000});
  let offset = 0;
  try {
    for (const part of parts) {
      const input = new Input({source:new UrlSource(mediaUrl(part.id)), formats:[MP4, WEBM]});
      try {
        const track = await input.getPrimaryVideoTrack();
        if (!track) throw new Error("镜头没有可用的视频轨道");
        if (!offset) {
          canvas.width = await track.getDisplayWidth();
          canvas.height = await track.getDisplayHeight();
          output.addVideoTrack(video);
          output.addAudioTrack(audio);
          await output.start();
        }
        const sound = await input.getPrimaryAudioTrack();
        let written = 0, audioTime = 0, frame = false;
        for await (const sample of new VideoSampleSink(track).samples(0, part.seconds)) {
          try {
            signal.throwIfAborted();
            const time = Math.max(0, sample.timestamp);
            if (time >= part.seconds) break;
            if (frame && time > written) await video.add(offset + written, time - written);
            sample.drawWithFit(ctx, {fit:"cover"});
            written = frame ? time : 0;
            frame = true;
            while (audioTime < written) await audio.add(await audioBlock(sound,audioTime++,rate,signal));
          } finally { sample.close(); }
        }
        if (!frame || written < part.seconds - 1) throw new Error("镜头时长不足，请重新生成");
        await video.add(offset + written, part.seconds - written);
        while (audioTime < part.seconds) await audio.add(await audioBlock(sound,audioTime++,rate,signal));
        offset += part.seconds;
      } finally { input.dispose(); }
    }
    await output.finalize();
  } catch(error) { await output.cancel().catch(()=>{}); throw error; }
  signal.throwIfAborted();
  return (await uploadLibraryAsset(new File([target.buffer!], `${name}.mp4`, {type:"video/mp4"}), "video/mp4", offset)).id;
}
