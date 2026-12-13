import dynamic from "next/dynamic";
import type { FileItem } from "@shared/types";
import type { useFileCardActions } from "./hooks";

const FileDetailDialog = dynamic(() =>
  import("./FileDetailDialog").then((m) => m.FileDetailDialog)
);
const FileEditDialog = dynamic(() =>
  import("./FileEditDialog").then((m) => m.FileEditDialog)
);
const ShareDialog = dynamic(() =>
  import("../file/share-dialog").then((m) => m.ShareDialog)
);

export function FileCardDialogs({
  file,
  actions,
}: {
  file: FileItem;
  actions: ReturnType<typeof useFileCardActions>;
}) {
  if (actions.showDetail)
    return (
      <FileDetailDialog file={file} open onOpenChange={actions.setShowDetail} />
    );
  if (actions.showEdit)
    return (
      <FileEditDialog
        file={file}
        open
        onOpenChange={actions.setShowEdit}
        onSuccess={actions.handleEditSuccess}
      />
    );
  if (actions.showShare)
    return (
      <ShareDialog
        open
        onOpenChange={actions.setShowShare}
        fileKey={file.name}
        fileName={file.metadata?.fileName}
      />
    );
  return null;
}
