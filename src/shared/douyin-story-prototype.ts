/** Experimental runtime for checking the platform video and choice APIs. */
export interface DouyinPrototypeScene {
  id: string;
  video: string;
  choices: ReadonlyArray<{ label: string; target: string }>;
}

interface PrototypeVideo {
  src: string;
  width: number;
  height: number;
  play(): void;
  destroy(): void;
  paintTo(
    canvas: unknown,
    dx: number,
    dy: number,
    sx: number,
    sy: number,
    width: number,
    height: number,
  ): void;
  onCanplay(listener: (scale: number) => void): void;
  onCandraw(listener: (scale: number) => void): void;
  onEnded?(listener: () => void): void;
  onError(listener: (error: unknown) => void): void;
}

interface PrototypeCanvas {
  width: number;
  height: number;
  getContext(kind: "2d"): {
    fillStyle: string;
    font: string;
    textAlign: string;
    fillRect(x: number, y: number, width: number, height: number): void;
    fillText(text: string, x: number, y: number): void;
  };
}

export interface DouyinPrototypePlatform {
  createCanvas(): PrototypeCanvas;
  createOffscreenVideo(): PrototypeVideo;
  onTouchEnd(
    listener: (event: {
      changedTouches: ReadonlyArray<{ clientX: number; clientY: number }>;
    }) => void,
  ): void;
  offTouchEnd(
    listener: (event: {
      changedTouches: ReadonlyArray<{ clientX: number; clientY: number }>;
    }) => void,
  ): void;
  requestFrame(callback: () => void): number;
  cancelFrame(id: number): void;
}

export function startDouyinStoryPrototype(
  platform: DouyinPrototypePlatform,
  scenes: readonly DouyinPrototypeScene[],
  entry: string,
  onError: (error: unknown) => void,
): () => void {
  const byId = new Map(scenes.map((scene) => [scene.id, scene]));
  if (
    byId.size !== scenes.length ||
    !byId.has(entry) ||
    scenes.some(
      (scene) =>
        !scene.video ||
        scene.choices.some((choice) => !byId.has(choice.target)),
    )
  ) {
    throw new Error("Invalid prototype scenes or destination");
  }
  const canvas = platform.createCanvas();
  const context = canvas.getContext("2d");
  let scene = byId.get(entry)!;
  let video: PrototypeVideo | undefined;
  let frame: number | undefined;
  let disposed = false;
  let drawable = false;
  let videoDrawFailed = false;
  let ended = false;

  function scheduleDraw(): void {
    if (!disposed && !ended && frame === undefined)
      frame = platform.requestFrame(draw);
  }

  function open(next: DouyinPrototypeScene): void {
    video?.destroy();
    scene = next;
    drawable = false;
    videoDrawFailed = false;
    ended = false;
    const current = platform.createOffscreenVideo();
    video = current;
    current.width = canvas.width;
    current.height = canvas.height;
    let hasAspectRatio = false;
    let hasFirstFrame = false;
    let aspectErrorReported = false;
    const setAspectRatio = (scale: number) => {
      if (!Number.isFinite(scale) || scale <= 0) return;
      const width = Math.max(
        1,
        Math.round(Math.min(canvas.width, canvas.height * scale)),
      );
      const height = Math.max(
        1,
        Math.round(Math.min(canvas.height, canvas.width / scale)),
      );
      if (current.width !== width) current.width = width;
      if (current.height !== height) current.height = height;
      hasAspectRatio = true;
    };
    current.onCanplay((scale) => {
      if (!disposed && video === current) {
        setAspectRatio(scale);
        if (hasFirstFrame && hasAspectRatio && !videoDrawFailed)
          drawable = true;
        current.play();
      }
    });
    current.onCandraw((scale) => {
      if (disposed || video !== current || videoDrawFailed) return;
      hasFirstFrame = true;
      setAspectRatio(scale);
      if (hasAspectRatio) {
        drawable = true;
      } else if (!aspectErrorReported) {
        aspectErrorReported = true;
        onError(new Error("Video aspect ratio is unavailable."));
      }
    });
    current.onError((error) => {
      if (!disposed && video === current) onError(error);
    });
    current.onEnded?.(() => {
      if (disposed || video !== current) return;
      ended = true;
      if (frame !== undefined) platform.cancelFrame(frame);
      frame = undefined;
    });
    current.src = next.video;
  }

  function draw(): void {
    frame = undefined;
    if (disposed || ended) return;
    try {
      context.fillStyle = "#000000";
      context.fillRect(0, 0, canvas.width, canvas.height);
      if (drawable && video) {
        try {
          video.paintTo(
            canvas,
            (canvas.width - video.width) / 2,
            (canvas.height - video.height) / 2,
            0,
            0,
            video.width,
            video.height,
          );
        } catch (error) {
          drawable = false;
          videoDrawFailed = true;
          onError(error);
        }
      }
      const width = canvas.width * 0.7;
      const height = 44;
      context.fillStyle = "#242424";
      context.font = "18px sans-serif";
      context.textAlign = "center";
      scene.choices.forEach((choice, index) => {
        const y = canvas.height * 0.65 + index * 56;
        context.fillStyle = "#242424";
        context.fillRect((canvas.width - width) / 2, y, width, height);
        context.fillStyle = "#ffffff";
        context.fillText(choice.label, canvas.width / 2, y + 28);
      });
    } catch (error) {
      onError(error);
      return;
    }
    scheduleDraw();
  }

  const onTouch = (event: {
    changedTouches: ReadonlyArray<{ clientX: number; clientY: number }>;
  }) => {
    const touch = event.changedTouches[0];
    if (
      !touch ||
      touch.clientX < canvas.width * 0.15 ||
      touch.clientX > canvas.width * 0.85
    )
      return;
    const offset = touch.clientY - canvas.height * 0.65;
    const index = Math.floor(offset / 56);
    const choice = scene.choices[index];
    if (offset >= 0 && offset % 56 < 44 && choice) {
      open(byId.get(choice.target)!);
      scheduleDraw();
    }
  };

  open(scene);
  platform.onTouchEnd(onTouch);
  scheduleDraw();
  return () => {
    if (disposed) return;
    disposed = true;
    if (frame !== undefined) platform.cancelFrame(frame);
    platform.offTouchEnd(onTouch);
    video?.destroy();
  };
}
