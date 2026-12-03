// utils/common.ts

// 判断是否为开发环境
export function isDev(env: any): boolean {
  const isDev = !env?.TG_BOT_TOKEN;
  return isDev;
}

/**
 * 编码 Content-Disposition header 中的文件名（支持中文等非 ASCII 字符）
 * 使用 RFC 5987 标准：filename*=UTF-8''<percent-encodedfilename>
 */
export function encodeContentDisposition(
  fileName: string,
  inline = true
): string {
  const disposition = inline ? "inline" : "attachment";
  const safeName =
    Array.from(fileName, (character) => {
      const point = character.codePointAt(0)!;
      return point >= 0xd800 && point <= 0xdfff ? "\uFFFD" : character;
    })
      .join("")
      .replace(/[\x00-\x1f\x7f/\\]/g, "_") || "download";
  const fallback = safeName.replace(/[^\x20-\x7e]|["%]/g, "_");
  const encodedFileName = encodeURIComponent(safeName).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encodedFileName}`;
}
