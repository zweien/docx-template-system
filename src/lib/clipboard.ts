import { toast } from "sonner";

interface CopyMessages {
  success?: string;
  error?: string;
}

/**
 * 复制文本到剪贴板。
 * navigator.clipboard 仅在安全上下文（HTTPS / localhost）可用，
 * 内网 HTTP 部署下会缺失或报错，此时退回 execCommand 方案。
 */
export async function copyToClipboard(text: string, messages?: CopyMessages) {
  const successMessage = messages?.success ?? "已复制到剪贴板";
  const errorMessage = messages?.error ?? "复制失败，请手动选中文本复制";

  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(successMessage);
      return;
    } catch {
      // 落入下方兜底方案
    }
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  textarea.remove();
  if (copied) {
    toast.success(successMessage);
  } else {
    toast.error(errorMessage);
  }
}
