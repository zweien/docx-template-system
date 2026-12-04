"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Download, Loader2, Play, Trash2, RefreshCw, RotateCcw, Upload } from "lucide-react"
import { toast } from "sonner"

interface BackupMeta {
  filename: string
  size: number
  createdAt: string
}

interface BackupConfig {
  enabled: boolean
  schedule: "daily" | "weekly" | "monthly"
}

export function BackupConfig() {
  const [config, setConfig] = useState<BackupConfig>({ enabled: false, schedule: "daily" })
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null)
  const [backups, setBackups] = useState<BackupMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [running, setRunning] = useState(false)
  const [restoring, setRestoring] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // 待确认的删除/恢复操作
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [restoreTarget, setRestoreTarget] = useState<string | null>(null)
  const [pendingUpload, setPendingUpload] = useState<File | null>(null)

  const load = useCallback(async () => {
    try {
      const [settingsRes, backupsRes] = await Promise.all([
        fetch("/api/admin/agent2/global-settings"),
        fetch("/api/admin/data-tables/backup"),
      ])
      const settingsData = await settingsRes.json()
      const backupsData = await backupsRes.json()

      if (settingsData.success) {
        setConfig(settingsData.data.backupConfig)
        setLastBackupAt(settingsData.data.lastBackupAt)
      }
      if (backupsData.success) {
        setBackups(backupsData.data)
      }
    } catch { /* ignore */ }
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const saveConfig = async (updates: Partial<BackupConfig>) => {
    setSaving(true)
    try {
      const newConfig = { ...config, ...updates }
      const res = await fetch("/api/admin/agent2/global-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ backupConfig: newConfig }),
      })
      const data = await res.json()
      if (data.success) {
        setConfig(newConfig)
      }
    } finally {
      setSaving(false)
    }
  }

  const handleRunBackup = async () => {
    setRunning(true)
    try {
      const res = await fetch("/api/admin/data-tables/backup", { method: "POST" })
      const data = await res.json()
      if (data.success) {
        await load()
        toast.success("备份完成")
      } else {
        toast.error(data.error?.message || "备份失败")
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "备份失败")
    } finally {
      setRunning(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      const res = await fetch("/api/admin/data-tables/backup", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: deleteTarget }),
      })
      const data = await res.json()
      if (res.ok && data.success) {
        toast.success("备份已删除")
      } else {
        toast.error(data.error?.message || "删除备份失败")
      }
      load()
    } catch {
      toast.error("删除备份失败")
    } finally {
      setDeleting(false)
      setDeleteTarget(null)
    }
  }

  const handleDownload = (filename: string) => {
    window.open(`/api/admin/data-tables/backup/${encodeURIComponent(filename)}`, "_blank")
  }

  const handleRestore = async () => {
    if (!restoreTarget) return
    setRestoring(restoreTarget)
    try {
      const res = await fetch("/api/admin/data-tables/backup", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: restoreTarget }),
      })
      const data = await res.json()
      if (data.success) {
        const { tablesProcessed, recordsRestored, skippedTables } = data.data
        let msg = `恢复成功：处理 ${tablesProcessed} 个表，恢复 ${recordsRestored} 条记录`
        if (skippedTables.length > 0) {
          msg += `；跳过的表（不存在）：${skippedTables.join("、")}`
        }
        toast.success(msg)
        await load()
      } else {
        toast.error(data.error?.message || "恢复失败")
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "恢复失败")
    } finally {
      setRestoring(null)
      setRestoreTarget(null)
    }
  }

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    if (!file.name.endsWith(".zip")) {
      toast.error("请上传 .zip 格式的备份文件")
      if (fileInputRef.current) {
        fileInputRef.current.value = ""
      }
      return
    }

    setPendingUpload(file)
  }

  const handleUploadRestore = async () => {
    if (!pendingUpload) return
    setUploading(true)
    try {
      const formData = new FormData()
      formData.append("file", pendingUpload)

      const res = await fetch("/api/admin/data-tables/backup", {
        method: "PUT",
        body: formData,
      })
      const data = await res.json()
      if (data.success) {
        const { tablesProcessed, recordsRestored, skippedTables, filesRestored } = data.data
        let msg = `恢复成功：处理 ${tablesProcessed} 个表，恢复 ${recordsRestored} 条记录`
        if (filesRestored > 0) {
          msg += `，恢复 ${filesRestored} 个附件`
        }
        if (skippedTables.length > 0) {
          msg += `；跳过的表（不存在）：${skippedTables.join("、")}`
        }
        toast.success(msg)
        await load()
      } else {
        toast.error(data.error?.message || "恢复失败")
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "恢复失败")
    } finally {
      setUploading(false)
      setPendingUpload(null)
      if (fileInputRef.current) {
        fileInputRef.current.value = ""
      }
    }
  }

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  const scheduleLabels: Record<string, string> = {
    daily: "每天",
    weekly: "每周",
    monthly: "每月",
  }

  if (loading) return <p className="text-sm text-muted-foreground">加载中...</p>

  return (
    <div className="space-y-4">
      {/* Config */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">自动备份</p>
            <p className="text-xs text-muted-foreground">
              {config.enabled
                ? `${scheduleLabels[config.schedule]}凌晨 3:00 自动备份`
                : "未启用"}
              {lastBackupAt && ` · 上次备份: ${new Date(lastBackupAt).toLocaleString("zh-CN")}`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Select
              items={scheduleLabels}
              value={config.schedule}
              onValueChange={(v) =>
                v && saveConfig({ schedule: v as BackupConfig["schedule"] })
              }
            >
              <SelectTrigger className="h-8 w-24 text-sm" aria-label="备份频率">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(scheduleLabels).map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Switch
              id="backup-enabled"
              checked={config.enabled}
              onCheckedChange={(checked) => saveConfig({ enabled: checked === true })}
              disabled={saving}
            />
            <Label htmlFor="backup-enabled" className="text-sm text-muted-foreground">
              {config.enabled ? "已启用" : "未启用"}
            </Label>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button onClick={handleRunBackup} disabled={running} size="sm">
            {running ? <Loader2 className="size-3 mr-1 animate-spin" /> : <Play className="size-3 mr-1" />}
            立即备份
          </Button>
          <Button variant="outline" onClick={load} size="sm">
            <RefreshCw className="size-3 mr-1" /> 刷新
          </Button>
          <input
            type="file"
            accept=".zip"
            ref={fileInputRef}
            onChange={handleFileUpload}
            className="hidden"
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? <Loader2 className="size-3 mr-1 animate-spin" /> : <Upload className="size-3 mr-1" />}
            上传恢复
          </Button>
        </div>
      </div>

      {/* Backup list */}
      <div className="space-y-1">
        {backups.map((b) => (
          <div key={b.filename} className="flex items-center gap-2 p-2 rounded-md bg-muted/50 text-sm">
            <div className="flex-1 min-w-0">
              <p className="truncate font-medium">{b.filename}</p>
              <p className="text-xs text-muted-foreground">
                {formatSize(b.size)} · {new Date(b.createdAt).toLocaleString("zh-CN")}
              </p>
            </div>
            <Button variant="ghost" size="icon-xs" onClick={() => handleDownload(b.filename)} title="下载" aria-label="下载备份">
              <Download className="size-3" />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => setRestoreTarget(b.filename)}
              disabled={restoring === b.filename}
              title="恢复"
              aria-label="从此备份恢复数据"
            >
              {restoring === b.filename
                ? <Loader2 className="size-3 animate-spin" />
                : <RotateCcw className="size-3" />
              }
            </Button>
            <Button variant="ghost" size="icon-xs" onClick={() => setDeleteTarget(b.filename)} title="删除" aria-label="删除备份">
              <Trash2 className="size-3 text-destructive" />
            </Button>
          </div>
        ))}
        {backups.length === 0 && (
          <p className="text-xs text-muted-foreground text-center py-2">暂无备份</p>
        )}
      </div>

      {/* 删除备份确认 */}
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除备份</AlertDialogTitle>
            <AlertDialogDescription>
              确定删除备份「{deleteTarget}」吗？删除后无法恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 从备份恢复确认：恢复会先删除当前所有数据表中的记录 */}
      <AlertDialog
        open={restoreTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRestoreTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>从备份恢复数据</AlertDialogTitle>
            <AlertDialogDescription>
              确定从备份「{restoreTarget}」恢复数据吗？这将删除当前所有数据表中的记录，并用备份数据替换，此操作无法撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleRestore} disabled={restoring !== null}>
              {restoring && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              确认恢复
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 上传备份恢复确认：恢复会先删除当前所有数据表中的记录 */}
      <AlertDialog
        open={pendingUpload !== null}
        onOpenChange={(open) => {
          if (!open) setPendingUpload(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>从上传的备份恢复数据</AlertDialogTitle>
            <AlertDialogDescription>
              确定从上传的文件「{pendingUpload?.name}」恢复数据吗？这将删除当前所有数据表中的记录，并用备份数据替换，此操作无法撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleUploadRestore} disabled={uploading}>
              {uploading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              确认恢复
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
