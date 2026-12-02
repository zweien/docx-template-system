"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Image as ImageIcon, Paperclip, Trash2, Upload, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DocxPreviewDialog } from "@/components/shared";
import { cn } from "@/lib/utils";

interface AttachmentItem {
  id: string;
  originalFileName: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  createdAt: string;
  uploadedBy?: { name: string } | null;
}

interface TemplateAttachmentsProps {
  templateId: string;
  /** 管理员可上传/删除；普通用户只读 */
  isAdmin?: boolean;
  /** 精简模式（填表页参考区） */
  compact?: boolean;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function fileIcon(mimeType: string, fileName: string) {
  const name = fileName.toLowerCase();
  if (mimeType.startsWith("image/") || /\.(png|jpe?g|gif|webp|bmp)$/.test(name)) {
    return <ImageIcon className="h-4 w-4 shrink-0 text-emerald-500" />;
  }
  if (mimeType === "application/pdf" || name.endsWith(".pdf")) {
    return <FileText className="h-4 w-4 shrink-0 text-red-500" />;
  }
  return <FileText className="h-4 w-4 shrink-0 text-blue-500" />;
}

function isImage(mimeType: string, fileName: string): boolean {
  const name = fileName.toLowerCase();
  return mimeType.startsWith("image/") || /\.(png|jpe?g|gif|webp|bmp)$/.test(name);
}

/** 模板参考附件：上传成功案例 / PDF 展示等，支持在线预览，供填表人参考。 */
export function TemplateAttachments({ templateId, isAdmin = false, compact = false }: TemplateAttachmentsProps) {
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/templates/${templateId}/attachments`);
      const data = await res.json();
      if (res.ok && data?.success) {
        setAttachments(data.data);
      }
    } catch {
      // 静默失败
    } finally {
      setLoading(false);
    }
  }, [templateId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const fd = new FormData();
      for (const f of Array.from(files)) fd.append("files", f);
      const res = await fetch(`/api/templates/${templateId}/attachments`, {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error?.message || "上传失败");
      }
      toast.success(`已上传 ${data.data.length} 个附件`);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "上传失败");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleDelete = async (attachmentId: string, name: string) => {
    if (!confirm(`确定删除附件「${name}」？`)) return;
    const res = await fetch(`/api/templates/${templateId}/attachments/${attachmentId}`, {
      method: "DELETE",
    });
    if (res.ok) {
      toast.success("附件已删除");
      setAttachments((prev) => prev.filter((a) => a.id !== attachmentId));
    } else {
      toast.error("删除失败");
    }
  };

  const previewUrl = (id: string) =>
    `/api/templates/${templateId}/attachments/${id}/download?inline=1`;

  if (loading) {
    return (
      <div className={cn("flex items-center gap-2 text-sm text-muted-foreground", compact && "text-xs")}>
        <Loader2 className="h-4 w-4 animate-spin" />
        加载参考附件…
      </div>
    );
  }

  if (attachments.length === 0 && !isAdmin) {
    return null; // 无附件且不可管理时不占位
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-sm font-medium">
          <Paperclip className="h-4 w-4 text-muted-foreground" />
          参考附件
          {attachments.length > 0 && (
            <span className="text-xs font-normal text-muted-foreground">
              （成功案例与说明文件，点击预览）
            </span>
          )}
        </div>
        {isAdmin && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              accept=".pdf,.docx,.doc,.png,.jpg,.jpeg,.gif,.webp,.xlsx,.pptx"
              onChange={(e) => handleUpload(e.target.files)}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              上传附件
            </Button>
          </>
        )}
      </div>

      {attachments.length === 0 ? (
        isAdmin && (
          <p className="text-xs text-muted-foreground">
            暂无参考附件。可上传以往的成功案例、PDF 说明等，供填表人在线预览参考。
          </p>
        )
      ) : (
        <ul className="space-y-1.5">
          {attachments.map((a) => (
            <li
              key={a.id}
              className={cn(
                "flex items-center gap-2 rounded-md border border-border px-2.5 py-2",
                compact && "px-2 py-1.5"
              )}
            >
              {fileIcon(a.mimeType, a.originalFileName)}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{a.originalFileName}</p>
                {!compact && (
                  <p className="text-xs text-muted-foreground">
                    {formatSize(a.fileSize)}
                    {a.uploadedBy?.name ? ` · ${a.uploadedBy.name} 上传` : ""}
                    {` · ${new Date(a.createdAt).toLocaleDateString("zh-CN")}`}
                  </p>
                )}
              </div>
              {isImage(a.mimeType, a.originalFileName) ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => window.open(previewUrl(a.id), "_blank")}
                >
                  预览
                </Button>
              ) : (
                <DocxPreviewDialog
                  url={`/api/templates/${templateId}/attachments/${a.id}/download`}
                  filename={a.originalFileName}
                  size="sm"
                />
              )}
              <a
                href={`/api/templates/${templateId}/attachments/${a.id}/download`}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                下载
              </a>
              {isAdmin && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => handleDelete(a.id, a.originalFileName)}
                  title="删除附件"
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
