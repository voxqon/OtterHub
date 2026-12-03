"use client";

import { t, useLocale } from "@/lib/i18n";
import { useFileUIStore } from "@/stores/file";
import { FileItem, FileType } from "@shared/types";
import { getFileUrl } from "@/lib/api";
import { shouldBlur, shouldLoadImage, cn } from "@/lib/utils";
import { PhotoView } from "react-photo-view";
import { NsfwSign } from "../file-card/NsfwSign";
import { useGeneralSettingsStore } from "@/stores/general-store";
import { Image } from "lucide-react";
import { useFileCardActions } from "../file-card/hooks";
import { FileActions } from "../file-card/FileActions";
import { FileDetailDialog } from "../file-card/FileDetailDialog";
import { FileEditDialog } from "../file-card/FileEditDialog";
import { ShareDialog } from "../file/share-dialog";
import { FileTagBadge } from "../FileTagBadge";

interface MasonryImageCardProps {
  file: FileItem;
}

export function MasonryImageCard({ file }: MasonryImageCardProps) {
  useLocale();
  const { safeMode, imageLoadMode, dataSaverThreshold } =
    useGeneralSettingsStore();
  const { forceLoadFiles, addForceLoadFile } = useFileUIStore();
  const actions = useFileCardActions(file);
  const tags = file.metadata?.tags ?? [];

  const blur = shouldBlur({ safeMode, tags });
  const shouldLoad = shouldLoadImage({
    fileType: FileType.Image,
    imageLoadMode,
    fileSize: file.metadata?.fileSize ?? 0,
    threshold: dataSaverThreshold * 1024 * 1024,
  });

  const load = shouldLoad || forceLoadFiles.includes(file.name);
  const imageUrl = getFileUrl(file.name);

  const imgContent = load ? (
    <img
      src={imageUrl}
      alt={file.metadata?.fileName}
      loading="lazy"
      decoding="async"
      className={cn(
        "w-full h-auto block transition-all duration-300",
        blur && "blur-xl",
        !blur && "cursor-zoom-in"
      )}
    />
  ) : (
    <div
      className="flex flex-col items-center justify-center w-full py-12 bg-muted/50 text-muted-foreground gap-2 cursor-pointer hover:bg-muted transition-colors"
      onClick={(e) => {
        e.stopPropagation();
        addForceLoadFile(file.name);
      }}
    >
      <Image className="w-7 h-7 opacity-60" aria-label={t("点击加载图片")} />
      <span className="text-xs font-medium">{t("点击加载")}</span>
    </div>
  );

  return (
    <>
      <div className="relative group rounded-2xl overflow-hidden bg-card border border-border shadow-2xs hover:shadow-md hover:border-primary/40 transition-all">
        {!blur && load ? (
          <PhotoView src={imageUrl}>{imgContent}</PhotoView>
        ) : (
          imgContent
        )}

        {blur && <NsfwSign />}

        {/* Top-right Quick Actions */}
        <div className="absolute top-2.5 right-2.5 z-10">
          <FileActions
            overlay
            onDownload={actions.handleDownload}
            onDelete={actions.handleDelete}
            onView={actions.handleView}
            onEdit={actions.handleEdit}
            onToggleLike={actions.handleToggleLike}
            onCopyLink={actions.handleCopyLink}
            onShowDetail={() => actions.setShowDetail(true)}
            onShare={actions.handleShare}
            isLiked={file.metadata?.liked || false}
          />
        </div>

        {/* Bottom Info Overlay */}
        <div className="pointer-events-none absolute bottom-0 left-0 right-0 p-2.5 bg-linear-to-t from-black/80 via-black/40 to-transparent opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mb-1">
              {tags.map((tag) => (
                <FileTagBadge key={tag} tag={tag} forceDark />
              ))}
            </div>
          )}
          <p
            className={cn(
              "text-xs font-medium text-white truncate",
              blur && "blur-xs"
            )}
          >
            {file.metadata?.fileName}
          </p>
        </div>
      </div>

      <FileDetailDialog
        file={file}
        open={actions.showDetail}
        onOpenChange={actions.setShowDetail}
      />
      <FileEditDialog
        file={file}
        open={actions.showEdit}
        onOpenChange={actions.setShowEdit}
        onSuccess={actions.handleEditSuccess}
      />
      <ShareDialog
        open={actions.showShare}
        onOpenChange={actions.setShowShare}
        fileKey={file.name}
        fileName={file.metadata?.fileName}
      />
    </>
  );
}
