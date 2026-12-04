"use client"

import { useState, useEffect } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog"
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
import { Trash2, Plus, Pencil, Wifi, CheckCircle, XCircle } from "lucide-react"

interface Model {
  id: string
  name: string
  providerId: string
  modelId: string
  baseUrl: string
  isGlobal: boolean
  extraParams?: Record<string, unknown> | null
}

const defaultForm = { name: "", providerId: "custom", modelId: "", baseUrl: "", apiKey: "", extraParams: "" }

function loadModels(): Promise<Model[]> {
  return fetch("/api/admin/agent2/models")
    .then(r => r.json())
    .then(data => (data.success ? data.data : []))
}

function parseExtraParams(value: string): Record<string, unknown> | undefined {
  const trimmed = value.trim()
  if (!trimmed) return undefined
  try {
    return JSON.parse(trimmed)
  } catch {
    return undefined
  }
}

export function AdminModelManager() {
  const [models, setModels] = useState<Model[]>([])
  const [addOpen, setAddOpen] = useState(false)
  const [form, setForm] = useState(defaultForm)
  const [extraParamsError, setExtraParamsError] = useState("")
  const [addError, setAddError] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [editingModel, setEditingModel] = useState<Model | null>(null)
  const [editForm, setEditForm] = useState(defaultForm)
  const [editExtraParamsError, setEditExtraParamsError] = useState("")
  const [testingId, setTestingId] = useState<string | null>(null)
  const [testResult, setTestResult] = useState<{ id: string; success: boolean; message: string } | null>(null)
  const [testExpanded, setTestExpanded] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Model | null>(null)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    loadModels().then(setModels)
  }, [])

  const handleAdd = async () => {
    setExtraParamsError("")
    setAddError("")
    const extraParams = form.extraParams.trim() ? parseExtraParams(form.extraParams) : undefined
    if (form.extraParams.trim() && extraParams === undefined) {
      setExtraParamsError("JSON 格式无效")
      return
    }
    setSubmitting(true)
    try {
      const res = await fetch("/api/admin/agent2/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, extraParams }),
      })
      const data = await res.json()
      if (data.success) {
        setAddOpen(false)
        setForm(defaultForm)
        loadModels().then(setModels)
      } else {
        setAddError(data.error?.message || "添加失败")
      }
    } catch (error) {
      setAddError(error instanceof Error ? error.message : "添加失败")
    } finally {
      setSubmitting(false)
    }
  }

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      const res = await fetch(`/api/admin/agent2/models/${deleteTarget.id}`, { method: "DELETE" })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        toast.error(data?.error?.message || "删除失败，请重试")
        return
      }
      toast.success("模型已删除")
      setDeleteTarget(null)
      loadModels().then(setModels)
    } catch {
      toast.error("删除失败，请重试")
    } finally {
      setDeleting(false)
    }
  }

  const handleEdit = (model: Model) => {
    setEditingModel(model)
    setEditForm({
      name: model.name,
      providerId: model.providerId,
      modelId: model.modelId,
      baseUrl: model.baseUrl,
      apiKey: "",
      extraParams: model.extraParams ? JSON.stringify(model.extraParams, null, 2) : "",
    })
    setEditExtraParamsError("")
    setEditOpen(true)
  }

  const handleEditSubmit = async () => {
    if (!editingModel) return
    setEditExtraParamsError("")
    const extraParams = editForm.extraParams.trim() ? parseExtraParams(editForm.extraParams) : undefined
    if (editForm.extraParams.trim() && extraParams === undefined) {
      setEditExtraParamsError("JSON 格式无效")
      return
    }
    const payload = {
      name: editForm.name,
      modelId: editForm.modelId,
      baseUrl: editForm.baseUrl,
      ...(editForm.apiKey && { apiKey: editForm.apiKey }),
      extraParams,
    }
    const res = await fetch(`/api/admin/agent2/models/${editingModel.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
    const data = await res.json()
    if (data.success) {
      setEditOpen(false)
      setEditingModel(null)
      setEditForm(defaultForm)
      loadModels().then(setModels)
    } else {
      setEditExtraParamsError(data.error?.message || "保存失败")
    }
  }

  const handleTestConnection = async (model: Model) => {
    setTestingId(model.id)
    setTestResult(null)
    setTestExpanded(false)
    try {
      const res = await fetch("/api/admin/agent2/models/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          modelId: model.id,
          baseUrl: model.baseUrl,
          modelIdOverride: model.modelId,
        }),
      })
      const data = await res.json()
      setTestResult({ id: model.id, success: data.success, message: data.message || data.error?.message })
    } catch (error) {
      setTestResult({ id: model.id, success: false, message: error instanceof Error ? error.message : "测试失败" })
    } finally {
      setTestingId(null)
      setTimeout(() => setTestResult(null), 3000)
    }
  }

  const envModels = models.filter(m => m.providerId === "env")
  const globalModels = models.filter(m => m.isGlobal && m.providerId !== "env")

  return (
    <div className="space-y-6">
      {/* Env default models - read only */}
      {envModels.length > 0 && (
        <div>
          <p className="text-sm font-medium mb-2">系统默认模型（环境变量配置）</p>
          <div className="space-y-1">
            {envModels.map(m => (
              <div key={m.id} className="flex items-center justify-between p-3 rounded-md bg-muted/50 text-sm">
                <div>
                  <p className="font-medium">{m.name}</p>
                  <p className="text-xs text-muted-foreground">Base URL: {m.baseUrl}</p>
                  <p className="text-xs text-muted-foreground">Model ID: {m.modelId}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Global models - admin managed */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-sm font-medium">全局模型（所有用户可见）</p>
          <Button variant="ghost" size="sm" onClick={() => { setAddError(""); setAddOpen(true) }}>
            <Plus className="size-3 mr-1" /> 添加
          </Button>
        </div>
        <div className="space-y-1">
          {globalModels.map(m => (
            <div key={m.id} className="flex items-center justify-between p-3 rounded-md bg-muted/50 text-sm">
              <div>
                <p className="font-medium">{m.name}</p>
                <p className="text-xs text-muted-foreground">Base URL: {m.baseUrl}</p>
                <p className="text-xs text-muted-foreground">Model ID: {m.modelId}</p>
                {m.extraParams && Object.keys(m.extraParams).length > 0 && (
                  <p className="text-xs text-muted-foreground">额外参数: {JSON.stringify(m.extraParams)}</p>
                )}
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => handleTestConnection(m)}
                  disabled={testingId === m.id}
                  title="测试连接"
                  aria-label={`测试连接 ${m.name}`}
                >
                  {testingId === m.id ? (
                    <span className="size-3 animate-spin">⟳</span>
                  ) : testResult?.id === m.id ? (
                    testResult.success ? (
                      <CheckCircle className="size-3 text-green-500" />
                    ) : (
                      <XCircle className="size-3 text-destructive" />
                    )
                  ) : (
                    <Wifi className="size-3" />
                  )}
                </Button>
                <Button variant="ghost" size="icon-xs" onClick={() => handleEdit(m)} title="编辑" aria-label={`编辑 ${m.name}`}>
                  <Pencil className="size-3" />
                </Button>
                <Button variant="ghost" size="icon-xs" onClick={() => setDeleteTarget(m)} title="删除" aria-label={`删除 ${m.name}`}>
                  <Trash2 className="size-3 text-destructive" />
                </Button>
              </div>
            </div>
          ))}
          {globalModels.length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-4">暂无全局模型</p>
          )}
        </div>
      </div>

      {/* Add model dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>添加全局模型</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Input placeholder="模型名称" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
            <Input placeholder="模型 ID (如 gpt-4o)" value={form.modelId} onChange={e => setForm(f => ({ ...f, modelId: e.target.value }))} />
            <Input placeholder="Base URL (如 https://api.openai.com/v1)" value={form.baseUrl} onChange={e => setForm(f => ({ ...f, baseUrl: e.target.value }))} />
            <Input type="password" placeholder="API Key (可选)" value={form.apiKey} onChange={e => setForm(f => ({ ...f, apiKey: e.target.value }))} />
            <div>
              <textarea
                className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                placeholder='额外参数 JSON，如 {"thinking": {"type": "disabled"}}'
                value={form.extraParams}
                onChange={e => { setForm(f => ({ ...f, extraParams: e.target.value })); setExtraParamsError("") }}
              />
              {extraParamsError && <p className="text-xs text-destructive mt-1">{extraParamsError}</p>}
            </div>
            {addError && <p className="text-sm text-destructive">{addError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>取消</Button>
            <Button onClick={handleAdd} disabled={!form.name || !form.modelId || !form.baseUrl || submitting}>
              {submitting ? "添加中..." : "添加"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit model dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑全局模型</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Input placeholder="模型名称" value={editForm.name} onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))} />
            <Input placeholder="模型 ID (如 gpt-4o)" value={editForm.modelId} onChange={e => setEditForm(f => ({ ...f, modelId: e.target.value }))} />
            <Input placeholder="Base URL (如 https://api.openai.com/v1)" value={editForm.baseUrl} onChange={e => setEditForm(f => ({ ...f, baseUrl: e.target.value }))} />
            <Input type="password" placeholder="API Key (留空则不修改)" value={editForm.apiKey} onChange={e => setEditForm(f => ({ ...f, apiKey: e.target.value }))} />
            <div>
              <textarea
                className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                placeholder='额外参数 JSON，如 {"thinking": {"type": "disabled"}}'
                value={editForm.extraParams}
                onChange={e => { setEditForm(f => ({ ...f, extraParams: e.target.value })); setEditExtraParamsError("") }}
              />
              {editExtraParamsError && <p className="text-xs text-destructive mt-1">{editExtraParamsError}</p>}
            </div>
          </div>
          <DialogFooter>
            <div className="flex-1 min-w-0">
              {testResult && testResult.id === editingModel?.id && !testResult.success && (
                <div>
                  <p className="text-sm text-destructive break-all" style={testExpanded ? {} : { display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                    {testResult.message}
                  </p>
                  <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setTestExpanded(e => !e)}>
                    {testExpanded ? "收起" : "展开"}
                  </Button>
                </div>
              )}
              {testResult && testResult.id === editingModel?.id && testResult.success && (
                <p className="text-sm text-green-500">{testResult.message}</p>
              )}
            </div>
            <Button variant="outline" onClick={() => setEditOpen(false)}>取消</Button>
            <Button variant="outline" onClick={async () => {
              if (!editingModel) return
              setTestingId(editingModel.id)
              try {
                const res = await fetch("/api/admin/agent2/models/test", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    modelId: editingModel.id,
                    baseUrl: editForm.baseUrl,
                    modelIdOverride: editForm.modelId,
                    apiKey: editForm.apiKey || undefined,
                  }),
                })
                const data = await res.json()
                setTestResult({ id: editingModel.id, success: data.success, message: data.message || "测试失败" })
              } catch (error) {
                setTestResult({ id: editingModel.id, success: false, message: error instanceof Error ? error.message : "测试失败" })
              } finally {
                setTestingId(null)
              }
            }} disabled={testingId !== null}>
              {testingId === editingModel?.id ? "测试中..." : "测试连接"}
            </Button>
            <Button onClick={handleEditSubmit} disabled={!editForm.name || !editForm.modelId || !editForm.baseUrl}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <AlertDialog open={deleteTarget != null} onOpenChange={(open) => { if (!open) setDeleteTarget(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除此全局模型？</AlertDialogTitle>
            <AlertDialogDescription>
              删除后，所有用户将无法再选择「{deleteTarget?.name}」进行对话，此操作无法恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={handleDeleteConfirm} disabled={deleting}>
              {deleting ? "删除中..." : "确认删除"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
