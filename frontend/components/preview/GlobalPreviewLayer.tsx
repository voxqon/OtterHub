"use client";

import dynamic from "next/dynamic";
import { usePreviewStore } from "@/stores/preview-store";

const GlobalAudioPlayer = dynamic(() =>
  import("./GlobalAudioPlayer").then((m) => m.GlobalAudioPlayer)
);
const GlobalVideoPlayer = dynamic(() =>
  import("./GlobalVideoPlayer").then((m) => m.GlobalVideoPlayer)
);
const GlobalTextReader = dynamic(() =>
  import("./GlobalTextReader").then((m) => m.GlobalTextReader)
);

export function GlobalPreviewLayer() {
  const { audio, video, text } = usePreviewStore();
  return (
    <>
      {audio && <GlobalAudioPlayer />}
      {video && <GlobalVideoPlayer />}
      {text && <GlobalTextReader key={text.file.name} />}
    </>
  );
}
