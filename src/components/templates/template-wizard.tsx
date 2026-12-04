"use client";
/* eslint-disable @next/next/no-img-element */

import React, { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Upload,
  FileText,
  ArrowLeft,
  ArrowRight,
  Check,
  Loader2,
  Image as LucideImage,
} from "lucide-react";
import { Button, LinkButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { PlaceholderConfigTable, type PlaceholderConfigTableHandle } from "./placeholder-config-table";
import { CategorySelect } from "./category-select";
import { HelpTooltip } from "@/components/shared/help-tooltip";
import { TagMultiSelect } from "./tag-multi-select";

// ── Types ──

interface TemplateWizardProps {
  templateId?: string;
}

interface TemplateInfo {
  id: string;
  name: string;
  fileName: string;
  originalFileName: string;
  fileSize: number;
  description: string | null;
  status: string;
  deliveryMode: string;
  screenshot: string | null;
  dataTableId: string | null;
  dataTable?: { id: string; name: string } | null;
  placeholderCount: number;
  currentVersion?: { id: string; version: number; publishedAt: string } | null;
  nextVersion: number;
  categoryId?: string | null;
  tags?: { id: string; name: string }[];
}

const STEPS = [
  { label: "上传文件", icon: Upload },
  { label: "配置占位符", icon: FileText },
  { label: "确认发布", icon: Check },
] as const;

// ── Component ──

export function TemplateWizard({ templateId }: TemplateWizardProps) {
  const isEditMode = !!templateId;
  const router = useRouter();

  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);
  const [workingTemplateId, setWorkingTemplateId] = useState<string | null>(
    templateId ?? null
  );

  // Step 1 state
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [currentFileName, setCurrentFileName] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [loadingTemplate, setLoadingTemplate] = useState(isEditMode);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const screenshotInputRef = useRef<HTMLInputElement>(null);
  const configTableRef = useRef<PlaceholderConfigTableHandle>(null);

  // Screenshot state
  const [screenshot, setScreenshot] = useState<File | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
  const [existingScreenshot, setExistingScreenshot] = useState<string | null>(null);

  // Drag & drop state
  const [isDragOver, setIsDragOver] = useState(false);

  // DOWNLOAD 型不配置占位符，编辑流程跳过「配置占位符」步骤
  const [isDownload, setIsDownload] = useState(false);

  // Step 3 state
  const [templateInfo, setTemplateInfo] = useState<TemplateInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(false);
  const [publishing, setPublishing] = useState(false);

  // 只改基本信息（未换文件）的已发布/已归档模板：保存即完成，不进入发布流程、不产生新版本
  const infoOnlyEdit =
    isEditMode &&
    !file &&
    (templateInfo?.status === "PUBLISHED" || templateInfo?.status === "ARCHIVED");

  // ── Fetch template info in edit mode ──

  const fetchTemplateInfo = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/templates/${id}`);
        if (!res.ok) {
          toast.error("获取模板信息失败");
          return null;
        }
        const data = await res.json();
        return data.data as TemplateInfo & { placeholders?: unknown[] };
      } catch {
        toast.error("获取模板信息失败");
        return null;
      }
    },
    []
  );

  useEffect(() => {
    if (!isEditMode || !templateId) return;

    const load = async () => {
      setLoadingTemplate(true);
      const data = await fetchTemplateInfo(templateId);
      if (data) {
        setName(data.name);
        setDescription(data.description ?? "");
        setCategoryId(data.categoryId ?? null);
        setTagIds(data.tags?.map((t: { id: string; name: string }) => t.id) ?? []);
        setCurrentFileName(data.originalFileName || data.fileName);
        setExistingScreenshot(data.screenshot);
        setIsDownload(data.deliveryMode === "DOWNLOAD");
        // 编辑模式第一步就需要知道模板状态（判断“只改信息”还是“换文件后需重新发布”）
        setTemplateInfo({
          ...data,
          placeholderCount: data.placeholders?.length ?? 0,
          nextVersion: 1,
        });
      }
      setLoadingTemplate(false);
    };

    load();
  }, [isEditMode, templateId, fetchTemplateInfo]);

  // ── Step 3: Fetch summary info ──

  const loadSummaryInfo = useCallback(async () => {
    if (!workingTemplateId) return;
    setLoadingInfo(true);

    try {
      const [templateRes, versionsRes] = await Promise.all([
        fetch(`/api/templates/${workingTemplateId}`),
        fetch(`/api/templates/${workingTemplateId}/versions`),
      ]);

      if (!templateRes.ok) {
        toast.error("获取模板信息失败");
        setLoadingInfo(false);
        return;
      }

      const templateData = await templateRes.json();
      const template = templateData.data;

      let nextVersion = 1;
      if (versionsRes.ok) {
        const versionsData = await versionsRes.json();
        const versions = versionsData.data as Array<{ version: number }>;
        if (versions && versions.length > 0) {
          nextVersion =
            Math.max(...versions.map((v) => v.version)) + 1;
        }
      }

      setTemplateInfo({
        id: template.id,
        name: template.name,
        fileName: template.fileName,
        originalFileName: template.originalFileName,
        fileSize: template.fileSize,
        description: template.description,
        screenshot: template.screenshot,
        status: template.status,
        deliveryMode: template.deliveryMode,
        dataTableId: template.dataTableId,
        dataTable: template.dataTable,
        placeholderCount: template.placeholders?.length ?? 0,
        currentVersion: template.currentVersion ?? null,
        nextVersion,
      });
    } catch {
      toast.error("获取模板信息失败");
    } finally {
      setLoadingInfo(false);
    }
  }, [workingTemplateId]);

  // ── Handlers ──

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (selected) {
      if (!selected.name.endsWith(".docx")) {
        toast.error("仅支持 .docx 格式文件");
        return;
      }
      setFile(selected);
      setCurrentFileName(selected.name);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      if (!dropped.name.endsWith(".docx")) {
        toast.error("仅支持 .docx 格式文件");
        return;
      }
      setFile(dropped);
      setCurrentFileName(dropped.name);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleScreenshotChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"].includes(file.type)) {
      toast.error("仅支持 png, jpg, jpeg, webp, gif 格式");
      return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => setScreenshotPreview(ev.target?.result as string);
    reader.readAsDataURL(file);
    setScreenshot(file);
  };

  const handleScreenshotPaste = useCallback((e: ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (const item of Array.from(items)) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          const reader = new FileReader();
          reader.onload = (ev) => setScreenshotPreview(ev.target?.result as string);
          reader.readAsDataURL(file);
          setScreenshot(file);
        }
        break;
      }
    }
  }, []);

  // Register paste handler
  useEffect(() => {
    document.addEventListener("paste", handleScreenshotPaste);
    return () => document.removeEventListener("paste", handleScreenshotPaste);
  }, [handleScreenshotPaste]);

  const handleStep1Submit = async () => {
    if (!name.trim()) {
      toast.error("请输入模板名称");
      return;
    }

    if (!categoryId) {
      toast.error("请选择分类");
      return;
    }

    if (!isEditMode && !file) {
      toast.error("请上传 .docx 文件");
      return;
    }

    setSubmitting(true);
    try {
      if (isEditMode && workingTemplateId) {
        // Edit mode: update template（上传了新文件时用 FormData 一并替换，否则 JSON）
        const hasNewFile = !!file && !isDownload;
        let res: Response;
        if (hasNewFile) {
          const formData = new FormData();
          formData.append("name", name);
          formData.append("description", description);
          formData.append("categoryId", categoryId || "");
          formData.append("tagIds", tagIds.join(","));
          formData.append("file", file!);
          res = await fetch(`/api/templates/${workingTemplateId}`, {
            method: "PUT",
            body: formData,
          });
        } else {
          res = await fetch(`/api/templates/${workingTemplateId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, description, categoryId, tagIds }),
          });
        }

        if (!res.ok) {
          const data = await res.json().catch(() => null);
          toast.error(data?.error?.message || "更新模板失败");
          return;
        }

        // Auto-parse placeholders only when a new file was uploaded (FILL 型)
        if (file && !isDownload) {
          const parseRes = await fetch(
            `/api/templates/${workingTemplateId}/placeholders`,
            { method: "POST" }
          );
          if (parseRes.ok) {
            toast.success("占位符已重新解析");
          }
        }

        // Upload screenshot if exists
        if (screenshot && workingTemplateId) {
          const screenshotFormData = new FormData();
          screenshotFormData.append("screenshot", screenshot);
          await fetch(`/api/templates/${workingTemplateId}/screenshot`, {
            method: "POST",
            body: screenshotFormData,
          });
        }

        if (hasNewFile) {
          toast.success("模板文件已替换，请重新发布后生效");
        } else if (
          templateInfo?.status === "PUBLISHED" ||
          templateInfo?.status === "ARCHIVED"
        ) {
          // 只改了基本信息（名称/描述/截图/分类/标签），模板内容未动：
          // 已发布/已归档模板无需也不应产生新版本，保存即完成
          toast.success("模板信息已更新");
          router.push(`/templates/${workingTemplateId}`);
          return;
        } else {
          toast.success("模板信息已更新");
        }
      } else {
        // Create mode: upload new template
        if (!file) {
          toast.error("请上传 .docx 文件");
          return;
        }

        const formData = new FormData();
        formData.append("name", name);
        formData.append("description", description);
        formData.append("categoryId", categoryId || "");
        formData.append("tagIds", tagIds.join(","));
        formData.append("file", file);

        const res = await fetch("/api/templates", {
          method: "POST",
          body: formData,
        });

        if (!res.ok) {
          const data = await res.json().catch(() => null);
          toast.error(data?.error?.message || "创建模板失败");
          return;
        }

        const result = await res.json();
        const newId = result.data.id;
        setWorkingTemplateId(newId);

        // Auto-parse placeholders
        const parseRes = await fetch(`/api/templates/${newId}/placeholders`, {
          method: "POST",
        });
        if (parseRes.ok) {
          toast.success("占位符已自动解析");
        }

        // Upload screenshot if exists
        if (screenshot) {
          const screenshotFormData = new FormData();
          screenshotFormData.append("screenshot", screenshot);
          await fetch(`/api/templates/${newId}/screenshot`, {
            method: "POST",
            body: screenshotFormData,
          });
        }

        toast.success("模板创建成功");
      }

      // DOWNLOAD 型无占位符步骤，直接进发布确认；FILL 型进配置占位符
      setCurrentStep(isDownload ? 3 : 2);
      // DOWNLOAD 型跳过占位符步骤，直接加载发布摘要
      if (isDownload) {
        loadSummaryInfo();
      }
    } catch {
      toast.error("操作失败，请重试");
    } finally {
      setSubmitting(false);
    }
  };

  const handleNext = async () => {
    if (currentStep === 1) {
      // handleStep1Submit 内部会按 isDownload 进入正确的下一步
      // （DOWNLOAD → 发布确认 step 3；FILL → 配置占位符 step 2）
      await handleStep1Submit();
    } else if (currentStep === 2) {
      // Save placeholder changes before proceeding
      if (configTableRef.current) {
        const saved = await configTableRef.current.save();
        if (!saved) return; // save failed, stay on step 2
      }
      loadSummaryInfo();
      setCurrentStep(3);
    }
  };

  const handlePrev = () => {
    if (currentStep === 2) setCurrentStep(1);
    else if (currentStep === 3) setCurrentStep(isDownload ? 1 : 2);
  };

  const handlePublish = async () => {
    if (!workingTemplateId) return;

    setPublishing(true);
    try {
      const res = await fetch(
        `/api/templates/${workingTemplateId}/publish`,
        { method: "POST" }
      );

      if (!res.ok) {
        const data = await res.json().catch(() => null);
        toast.error(data?.error?.message || "发布失败");
        return;
      }

      toast.success("版本发布成功");
      router.push(`/templates/${workingTemplateId}`);
    } catch {
      toast.error("发布失败，请重试");
    } finally {
      setPublishing(false);
    }
  };

  // ── Render ──

  const cancelHref = isEditMode
    ? `/templates/${templateId}`
    : "/templates";

  if (loadingTemplate) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        <span className="ml-2 text-muted-foreground">加载中...</span>
      </div>
    );
  }

  return (
    <div className={`mx-auto space-y-6 ${currentStep === 2 ? 'max-w-6xl' : 'max-w-3xl'}`}>
      {/* Step Indicator（DOWNLOAD 型隐藏「配置占位符」步骤） */}
      <div className="flex items-center justify-center gap-2">
        {STEPS.filter((_, index) => !(isDownload && index === 1)).map((step, index) => {
          // 过滤后重新编号：DOWNLOAD 型为 [上传文件, 确认发布]
          const stepNum = (isDownload
            ? (index === 0 ? 1 : 3)
            : (index + 1)) as 1 | 2 | 3;
          const isActive = currentStep === stepNum;
          const isCompleted = currentStep > stepNum;
          const Icon = step.icon;

          return (
            <React.Fragment key={stepNum}>
              {index > 0 && (
                <div
                  className={`h-px w-12 ${
                    currentStep > stepNum
                      ? "bg-primary"
                      : "bg-border"
                  }`}
                />
              )}
              <div className="flex flex-col items-center gap-1.5">
                <div
                  className={`flex h-9 w-9 items-center justify-center rounded-full border-2 transition-colors ${
                    isActive
                      ? "border-primary bg-primary text-primary-foreground"
                      : isCompleted
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-muted text-muted-foreground"
                  }`}
                >
                  {isCompleted ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <Icon className="h-4 w-4" />
                  )}
                </div>
                <span
                  className={`text-xs ${
                    isActive
                      ? "font-medium text-foreground"
                      : "text-muted-foreground"
                  }`}
                >
                  {step.label}
                </span>
              </div>
            </React.Fragment>
          );
        })}
      </div>

      {/* Step Content */}
      <Card>
        <CardContent className="pt-6">
          {currentStep === 1 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-semibold">
                  {isEditMode ? "编辑模板信息" : "上传文件并填写基本信息"}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {isDownload
                    ? "修改文件下载型模板的名称、描述等基本信息"
                    : isEditMode
                      ? "修改模板名称、描述或替换文件"
                      : "选择 .docx 模板文件并填写模板名称"}
                </p>
              </div>

              {/* File Upload Area（DOWNLOAD 型不在此处管理文件，文件清单在详情页维护） */}
              {!isDownload && (
              <div className="space-y-2">
                <label className="text-sm font-medium">
                  模板文件 {isEditMode ? "(可选，留空则不替换)" : ""} <HelpTooltip text="上传包含 {{ 占位符 }} 标记的 .docx 文件，系统会自动识别其中的占位符" />
                </label>
                <div
                  className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 transition-colors ${
                    isDragOver
                      ? "border-primary bg-primary/5"
                      : file
                        ? "border-primary/50 bg-primary/5"
                        : "border-border hover:border-primary/50 hover:bg-muted/50"
                  }`}
                  onDrop={handleDrop}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {file ? (
                    <>
                      <FileText className="mb-2 h-8 w-8 text-primary" />
                      <p className="text-sm font-medium">{currentFileName}</p>
                      <p className="text-xs text-muted-foreground">
                        点击或拖拽替换文件
                      </p>
                    </>
                  ) : isEditMode && currentFileName ? (
                    <>
                      <FileText className="mb-2 h-8 w-8 text-muted-foreground" />
                      <p className="text-sm font-medium">{currentFileName}</p>
                      <p className="text-xs text-muted-foreground">
                        点击或拖拽替换文件
                      </p>
                    </>
                  ) : (
                    <>
                      <Upload className="mb-2 h-8 w-8 text-muted-foreground" />
                      <p className="text-sm text-muted-foreground">
                        拖拽 .docx 文件到此处，或点击选择
                      </p>
                    </>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".docx"
                    className="hidden"
                    onChange={handleFileChange}
                  />
                </div>
              </div>
              )}

              {isDownload && (
                <div className="rounded-lg border border-dashed border-muted-foreground/25 bg-muted/30 p-4 text-sm text-muted-foreground">
                  文件下载型模板的文件在详情页「文件清单」处管理（上传/删除），此处仅编辑模板基本信息。
                </div>
              )}

              {/* Name */}
              <div className="space-y-2">
                <label className="text-sm font-medium">
                  模板名称 <span className="text-destructive">*</span> <HelpTooltip text="模板的显示名称，会出现在模板列表和填表页面" />
                </label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：劳动合同模板"
                />
              </div>

              {/* Description */}
              <div className="space-y-2">
                <label className="text-sm font-medium">描述（可选） <HelpTooltip text="模板的简要说明，帮助用户了解模板用途" /></label>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="简要描述模板用途"
                  rows={3}
                />
              </div>

              {/* Category */}
              <div className="space-y-2">
                <label className="text-sm font-medium">
                  分类 <span className="text-destructive">*</span> <HelpTooltip text="将模板归类到不同分类中，便于管理和查找" />
                </label>
                <CategorySelect value={categoryId} onChange={setCategoryId} />
              </div>

              {/* Tags */}
              <div className="space-y-2">
                <label className="text-sm font-medium">标签（可选） <HelpTooltip text="为模板添加标签，支持多标签筛选" /></label>
                <TagMultiSelect value={tagIds} onChange={setTagIds} />
              </div>

              {/* Screenshot Upload */}
              <div className="space-y-2">
                <label className="text-sm font-medium">模板截图（可选） <HelpTooltip text="上传模板的预览截图，方便用户在列表中识别模板" /></label>
                <div
                  className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-4 transition-colors ${
                    screenshotPreview
                      ? "border-primary/50 bg-primary/5"
                      : "border-border hover:border-primary/50 hover:bg-muted/50"
                  }`}
                  onClick={() => screenshotInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") screenshotInputRef.current?.click();
                  }}
                  tabIndex={0}
                  role="button"
                >
                  {screenshotPreview ? (
                    <div className="relative w-full">
                      <img src={screenshotPreview} alt="截图预览" className="mx-auto max-h-32 object-contain" />
                      <button
                        type="button"
                        aria-label="移除截图"
                        onClick={(e) => {
                          e.stopPropagation();
                          setScreenshot(null);
                          setScreenshotPreview(null);
                        }}
                        className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-destructive text-destructive-foreground"
                      >
                        ×
                      </button>
                    </div>
                  ) : existingScreenshot ? (
                    <div className="relative w-full">
                      <img src={existingScreenshot} alt="当前截图" className="mx-auto max-h-32 object-contain" />
                      <button
                        type="button"
                        aria-label="移除当前截图"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExistingScreenshot(null);
                          setScreenshotPreview(null);
                          setScreenshot(null);
                        }}
                        className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-destructive text-destructive-foreground"
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <>
                      <LucideImage className="mb-2 h-8 w-8 text-muted-foreground" />
                      <p className="text-sm text-muted-foreground">点击选择图片或 Ctrl+V 粘贴</p>
                    </>
                  )}
                </div>
                <input
                  ref={screenshotInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/jpg,image/webp,image/gif"
                  className="hidden"
                  onChange={handleScreenshotChange}
                />
              </div>
            </div>
          )}

          {currentStep === 2 && workingTemplateId && (
            <div className="space-y-4">
              <div>
                <h2 className="text-lg font-semibold">配置占位符</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  调整占位符的标签、输入类型、默认值等配置
                </p>
              </div>
              <PlaceholderConfigTable
                ref={configTableRef}
                templateId={workingTemplateId}
                hideActions
              />
            </div>
          )}

          {currentStep === 3 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-semibold">确认并发布</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  检查模板信息，确认无误后发布版本
                </p>
              </div>

              {loadingInfo ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  <span className="ml-2 text-sm text-muted-foreground">
                    加载信息中...
                  </span>
                </div>
              ) : templateInfo ? (
                <div className="space-y-4">
                  <div className="rounded-lg border">
                    <table className="w-full text-sm">
                      <tbody>
                        <tr className="border-b">
                          <td className="px-4 py-3 font-medium text-muted-foreground w-32">
                            模板名称
                          </td>
                          <td className="px-4 py-3">{templateInfo.name}</td>
                        </tr>
                        <tr className="border-b">
                          <td className="px-4 py-3 font-medium text-muted-foreground">
                            文件名
                          </td>
                          <td className="px-4 py-3">
                            {templateInfo.originalFileName}
                          </td>
                        </tr>
                        {!isDownload && (
                        <tr className="border-b">
                          <td className="px-4 py-3 font-medium text-muted-foreground">
                            占位符数量
                          </td>
                          <td className="px-4 py-3">
                            {templateInfo.placeholderCount} 个
                          </td>
                        </tr>
                        )}
                        {templateInfo.dataTable && (
                          <tr className="border-b">
                            <td className="px-4 py-3 font-medium text-muted-foreground">
                              关联数据表
                            </td>
                            <td className="px-4 py-3">
                              {templateInfo.dataTable.name}
                            </td>
                          </tr>
                        )}
                        {templateInfo.currentVersion && (
                          <tr className="border-b">
                            <td className="px-4 py-3 font-medium text-muted-foreground">
                              当前版本
                            </td>
                            <td className="px-4 py-3">
                              v{templateInfo.currentVersion.version}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="rounded-lg border border-primary/20 bg-primary/5 p-4">
                    <p className="text-sm text-primary">
                      发布后将创建版本 v{templateInfo.nextVersion}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  无法加载模板信息
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Navigation Bar */}
      <div className="flex items-center justify-between">
        <LinkButton
          variant="outline"
          href={cancelHref}
        >
          取消
        </LinkButton>

        <div className="flex items-center gap-2">
          {currentStep > 1 && (
            <Button variant="outline" onClick={handlePrev}>
              <ArrowLeft className="h-4 w-4" />
              上一步
            </Button>
          )}

          {currentStep < 3 ? (
            <Button onClick={handleNext} disabled={submitting}>
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              {infoOnlyEdit ? "保存" : "下一步"}
              {!infoOnlyEdit && <ArrowRight className="h-4 w-4" />}
            </Button>
          ) : (
            <Button
              onClick={handlePublish}
              disabled={publishing || !templateInfo}
            >
              {publishing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              发布版本 v{templateInfo?.nextVersion ?? 1}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
