import { FileApiPanel } from "@/components/settings/public-api-tab/FileApiPanel";

export default function ApiKeysPage() {
  return (
    <div className="mx-auto max-w-4xl py-2">
      <FileApiPanel showFooterLinks={false} />
    </div>
  );
}
