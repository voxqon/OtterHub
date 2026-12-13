import { Music, Video, FileText } from "lucide-react";
import { shouldBlur, shouldLoadImage, cn } from "@/lib/utils";
import { getFileUrl } from "@/lib/api";
import { FileTag, FileType } from "@shared/types";
import { FileImagePreview } from "../FileImagePreview";
import { ImageLoadMode } from "@/lib/types";
import { useGeneralSettingsStore } from "@/stores/general-store";

export const ICON_DISPLAY_SIZE = "h-18 w-18";

interface FileContentProps {
  fileType: FileType;
  fileKey: string;
  fileName?: string;
  safeMode: boolean;
  canPreview: boolean;
  tags?: FileTag[];
  fileSize?: number;
  imageLoadMode: ImageLoadMode;
  thumbUrl?: string;
  className?: string;
  imgSrc?: string;
}

export function FileContent({
  fileType,
  fileKey,
  fileName,
  safeMode,
  canPreview,
  tags,
  fileSize,
  imageLoadMode,
  thumbUrl,
  className,
  imgSrc,
}: FileContentProps) {
  const dataSaverThreshold = useGeneralSettingsStore(
    (s) => s.dataSaverThreshold
  );
  const blur = shouldBlur({ safeMode, tags });
  const load = shouldLoadImage({
    fileType,
    imageLoadMode,
    fileSize,
    threshold: dataSaverThreshold * 1024 * 1024,
  });

  if (fileType === FileType.Image) {
    return (
      <FileImagePreview
        src={imgSrc || getFileUrl(fileKey)}
        alt={fileName || fileKey}
        fileKey={fileKey}
        shouldLoad={load}
        shouldBlur={blur}
        canPreview={canPreview}
      />
    );
  }

  if (fileType === FileType.Video) {
    // 如果有缩略图，显示缩略图
    if (thumbUrl && imageLoadMode !== ImageLoadMode.NoImage) {
      return (
        <img
          src={thumbUrl}
          alt={fileName || fileKey}
          loading="lazy"
          decoding="async"
          className={cn(
            "w-full h-full object-cover transition-all duration-300",
            blur ? "blur-xl scale-110" : "blur-0 scale-100"
          )}
        />
      );
    }
    if (!fileName) return <Video className={className} />;
    return (
      <svg
        aria-hidden
        viewBox="0 0 64 64"
        className={className}
        fill="currentColor"
      >
        <rect x="6" y="13" width="52" height="38" rx="8" opacity=".14" />
        <rect
          x="6"
          y="13"
          width="52"
          height="38"
          rx="8"
          stroke="currentColor"
          strokeWidth="2.5"
          fill="none"
        />
        <path d="M27 24a1.4 1.4 0 0 1 2.1-1.2l13 8a1.4 1.4 0 0 1 0 2.4l-13 8A1.4 1.4 0 0 1 27 40Z" />
      </svg>
    );
  }

  if (fileType === FileType.Audio) {
    if (!fileName) return <Music className={className} />;
    return (
      <svg
        aria-hidden
        viewBox="0 0 64 64"
        className={className}
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
      >
        <path opacity=".4" d="M4 29v6m7-14v22m42-20v18m7-12v6" />
        <path d="M18 25v14m7-26v38m7-31v24m7-34v44m7-29v14" />
      </svg>
    );
  }

  const ext = fileName?.match(/\.([a-z\d]{1,5})$/i)?.[1]?.toUpperCase();
  if (!ext) return <FileText className={className} />;
  return (
    <svg
      aria-hidden
      viewBox="0 0 64 64"
      className={className}
      fill="currentColor"
    >
      <path
        d="M18 5h19l13 13v35a6 6 0 0 1-6 6H18a6 6 0 0 1-6-6V11a6 6 0 0 1 6-6Z"
        opacity=".13"
      />
      <path
        d="M37 5v10a4 4 0 0 0 4 4h9M18 5h19l13 13v35a6 6 0 0 1-6 6H18a6 6 0 0 1-6-6V11a6 6 0 0 1 6-6Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <text
        x="31"
        y="42"
        textAnchor="middle"
        fontWeight="700"
        fontSize={ext.length > 3 ? 9 : 13}
      >
        {ext}
      </text>
    </svg>
  );
}
