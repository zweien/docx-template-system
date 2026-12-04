"use client"

import { useChat } from "@ai-sdk/react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { DefaultChatTransport, type FileUIPart, type UIMessage } from "ai"
import { toast } from "sonner"

// AI Elements
import { Conversation, ConversationContent, ConversationEmptyState, ConversationScrollButton } from "@/components/ai-elements/conversation"
import {
  PromptInput,
  PromptInputButton,
  PromptInputTextarea,
  PromptInputSubmit,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputProvider,
  PromptInputTools,
  usePromptInputAttachments,
  type PromptInputMessage,
} from "@/components/ai-elements/prompt-input"
import { Suggestions, Suggestion } from "@/components/ai-elements/suggestion"
import { Message, MessageContent } from "@/components/ai-elements/message"
import {
  Attachment,
  AttachmentInfo,
  AttachmentPreview,
  AttachmentRemove,
  Attachments,
} from "@/components/ai-elements/attachments"

import { MessageParts } from "./message-parts"
import { Button } from "@/components/ui/button"
import { PanelLeftClose, PanelLeft, Paperclip, Sparkles, ChevronDown } from "lucide-react"
import {
  ModelSelector,
  ModelSelectorTrigger,
  ModelSelectorContent,
  ModelSelectorInput,
  ModelSelectorList,
  ModelSelectorEmpty,
  ModelSelectorGroup,
  ModelSelectorItem,
  ModelSelectorName,
  ModelSelectorSeparator,
} from "@/components/ai-elements/model-selector"
import {
  buildAttachmentMessageText,
  uploadAgent2Files,
} from "@/lib/agent2/file-attachments"

interface ChatAreaProps {
  conversationId: string
  onToggleSidebar?: () => void
  sidebarCollapsed?: boolean
  onMobileMenuOpen?: () => void
  defaultModel?: string
  tableId?: string
}

function PromptInputAttachmentsPreview() {
  const attachments = usePromptInputAttachments()

  if (attachments.files.length === 0) {
    return null
  }

  return (
    <Attachments className="w-full" variant="list">
      {attachments.files.map((file) => (
        <Attachment
          key={file.id}
          data={file}
          onRemove={() => attachments.remove(file.id)}
        >
          <AttachmentPreview />
          <AttachmentInfo showMediaType />
          <AttachmentRemove label="移除附件" />
        </Attachment>
      ))}
    </Attachments>
  )
}

function PromptInputAttachmentButton({ disabled = false }: { disabled?: boolean }) {
  const attachments = usePromptInputAttachments()

  return (
    <PromptInputButton
      aria-label="添加附件"
      onClick={() => attachments.openFileDialog()}
      tooltip="添加附件"
      disabled={disabled}
    >
      <Paperclip className="size-4" />
    </PromptInputButton>
  )
}

export function ChatArea({ conversationId, onToggleSidebar, sidebarCollapsed, onMobileMenuOpen, defaultModel, tableId }: ChatAreaProps) {
  const [modelName, setModelName] = useState("")
  const [model, setModel] = useState(defaultModel || "")
  const [models, setModels] = useState<{ id: string; name: string; providerId: string; modelId: string }[]>([])
  const [inputError, setInputError] = useState<string | null>(null)
  const [lastSubmittedText, setLastSubmittedText] = useState<string | null>(null)
  const [loadedConversationId, setLoadedConversationId] = useState<string | null>(null)
  const [mounted, setMounted] = useState(false)
  const [suggestions, setSuggestions] = useState<string[]>([])

  useEffect(() => { setMounted(true) }, [])

  useEffect(() => {
    fetch("/api/agent2/suggestions")
      .then(res => res.json())
      .then(data => { if (data.success) setSuggestions(data.data) })
      .catch(() => { /* keep empty */ })
  }, [])

  // 使用 conversationId 作为 chatKey，切换模型时不重新创建会话
  const chatKey = conversationId

  // transport 只配置端点，model/tableId 在每次 sendMessage 调用时通过 body 传入，
  // 避免 transport 闭包捕获过期的 model 值（model 在挂载后异步加载，首次渲染时为空）。
  const transport = useMemo(() => new DefaultChatTransport({
    api: `/api/agent2/conversations/${conversationId}/chat`,
  }), [conversationId])

  const {
    messages,
    status,
    sendMessage,
    stop,
    error,
    clearError,
    addToolOutput,
    setMessages,
  } = useChat({
    id: chatKey,
    transport,
  })

  // Sync defaultModel prop changes to local state
  useEffect(() => {
    if (defaultModel) {
      setModel(defaultModel)
    }
  }, [defaultModel])

  // Load initial model settings + name on mount
  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const settingsRes = await fetch("/api/agent2/settings")
        const settingsData = await settingsRes.json()
        if (!active) return

        const savedModel = settingsData.success ? settingsData.data.defaultModel : null
        if (savedModel) {
          setModel(savedModel)
        }

        const modelsRes = await fetch("/api/agent2/models")
        const modelsData = await modelsRes.json()
        if (!active || !modelsData?.success) return

        const availableModels = modelsData.data as { id: string; name: string; providerId: string; modelId: string }[]
        setModels(availableModels)
        const resolvedModel = savedModel || defaultModel
        const current = availableModels.find((m) => m.id === resolvedModel)
        if (current) {
          setModelName(current.name)
        } else if (availableModels.length > 0) {
          // Fallback to first available model when saved/default doesn't exist
          setModel(availableModels[0].id)
          setModelName(availableModels[0].name)
        }
      } catch {
        // fallback
      }
    })()
    return () => { active = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Update model display name when model changes
  useEffect(() => {
    let active = true
    fetch("/api/agent2/models")
      .then(res => res.json())
      .then(data => {
        if (!active || !data?.success) return
        const available = data.data as { id: string; name: string }[]
        const current = available.find((m) => m.id === model)
        if (current) {
          setModelName(current.name)
        } else if (available.length > 0 && model) {
          setModel(available[0].id)
          setModelName(available[0].name)
        }
      })
      .catch(() => {})
    return () => { active = false }
  }, [model])

  useEffect(() => {
    let active = true

    void fetch(`/api/agent2/conversations/${conversationId}`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error("加载历史消息失败")
        }

        return res.json()
      })
      .then((data) => {
        if (!active) {
          return
        }

        const historyMessages: UIMessage[] = Array.isArray(data?.data?.messages)
          ? data.data.messages.map((message: {
              id: string
              role: string
              parts: unknown[]
            }) => ({
              id: message.id,
              role: message.role as UIMessage["role"],
              parts: Array.isArray(message.parts) ? message.parts : [],
            }))
          : []

        setMessages(historyMessages)
        setLoadedConversationId(conversationId)
      })
      .catch(() => {
        if (!active) {
          return
        }

        setMessages([])
        setLoadedConversationId(conversationId)
      })

    return () => {
      active = false
    }
  }, [conversationId, setMessages])

  const historyLoaded = loadedConversationId === conversationId
  const latestAssistantMessageId = useMemo(
    () => [...messages].reverse().find((message) => message.role === "assistant")?.id,
    [messages]
  )

  const handleSubmit = useCallback(
    ({ text, files }: PromptInputMessage) => {
      if (!historyLoaded) {
        return
      }

      setInputError(null)
      if (!text.trim() && files.length === 0) return

      // 每次发送时携带当前 model/tableId，避免 transport 闭包捕获过期值
      const chatBody = { model, ...(tableId ? { tableId } : {}) }

      // 记录最近一次发送的内容，发送失败时供「重试」按钮重新提交
      setLastSubmittedText(text)

      if (files.length === 0) {
        void sendMessage({ text }, { body: chatBody })
        return
      }

      void (async () => {
        const uploads = await uploadAgent2Files(files as FileUIPart[])
        const messageText = buildAttachmentMessageText(text, uploads)
        setLastSubmittedText(messageText)
        await sendMessage({ text: messageText }, { body: chatBody })
      })().catch((error) => {
        setInputError(error instanceof Error ? error.message : "附件上传失败")
      })
    },
    [historyLoaded, sendMessage, model, tableId]
  )

  const handleRetry = useCallback(() => {
    if (lastSubmittedText == null) return
    setInputError(null)
    clearError()
    void sendMessage({ text: lastSubmittedText }, { body: { model, ...(tableId ? { tableId } : {}) } })
  }, [lastSubmittedText, clearError, sendMessage, model, tableId])

  const handleSuggestionClick = useCallback(
    (suggestion: string) => {
      handleSubmit({ text: suggestion, files: [] })
    },
    [handleSubmit]
  )

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center gap-2 px-4 py-2 border-b shrink-0">
        {onToggleSidebar && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="hidden md:inline-flex"
            aria-label={sidebarCollapsed ? "展开侧边栏" : "收起侧边栏"}
            title={sidebarCollapsed ? "展开侧边栏" : "收起侧边栏"}
            onClick={onToggleSidebar}
          >
            {mounted ? (
              sidebarCollapsed ? (
                <PanelLeft className="size-4" />
              ) : (
                <PanelLeftClose className="size-4" />
              )
            ) : (
              <PanelLeftClose className="size-4" />
            )}
          </Button>
        )}
        {onMobileMenuOpen && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="md:hidden"
            aria-label="打开会话列表"
            title="打开会话列表"
            onClick={onMobileMenuOpen}
          >
            <PanelLeft className="size-4" />
          </Button>
        )}
        <span className="text-sm font-medium truncate">AI 助手</span>
      </div>

      {/* Messages */}
      <Conversation className="flex-1">
        {!historyLoaded ? (
          <ConversationContent>
            <ConversationEmptyState
              title="正在加载历史消息"
              description="请稍候，正在恢复当前会话内容"
              icon={<Sparkles className="size-12 text-muted-foreground/50" />}
            />
          </ConversationContent>
        ) : messages.length === 0 ? (
          <ConversationContent>
            <ConversationEmptyState
              title="开始新对话"
              description="问我任何关于数据表、模板或记录的问题"
              icon={<Sparkles className="size-12 text-muted-foreground/50" />}
            >
              <div className="mt-4">
                <Suggestions>
                  {suggestions.map((s) => (
                    <Suggestion key={s} suggestion={s} onClick={handleSuggestionClick} />
                  ))}
                </Suggestions>
              </div>
            </ConversationEmptyState>
          </ConversationContent>
        ) : (
          <ConversationContent>
            {messages.map((message) => (
              <Message key={message.id} from={message.role}>
                <MessageContent>
                  <MessageParts
                    message={message}
                    chatStatus={message.id === latestAssistantMessageId ? status : "ready"}
                    onToolConfirm={async ({ toolCallId, toolName, result }) => {
                      // 先注入工具结果，再触发 AI 续写
                      await addToolOutput({
                        tool: toolName as "dynamic",
                        toolCallId,
                        output: result,
                      })
                      // Trigger AI continuation after user confirms tool execution.
                      // 必须带一条用户消息：服务端按「最近一条用户消息 + 新助手消息」落库，
                      // 不带消息续写会因旧用户消息 id 重复导致整条保存失败（刷新后回复丢失）
                      void sendMessage(
                        { text: "确认执行" },
                        { body: { model, ...(tableId ? { tableId } : {}) } }
                      )
                    }}
                    onToolReject={async ({ toolCallId, toolName }) => {
                      // 告诉模型用户拒绝了该操作，避免模型重复发起同样的工具调用
                      await addToolOutput({
                        tool: toolName as "dynamic",
                        toolCallId,
                        output: { success: false, denied: true, message: "用户拒绝执行此操作" },
                      })
                      // 同上：带上用户的决定，保证续写回复能落库
                      void sendMessage(
                        { text: "拒绝执行" },
                        { body: { model, ...(tableId ? { tableId } : {}) } }
                      )
                    }}
                  />
                </MessageContent>
              </Message>
            ))}
          </ConversationContent>
        )}
        <ConversationScrollButton />
      </Conversation>

      {/* Input area */}
      <div className="shrink-0 border-t p-4">
        <PromptInputProvider>
          <PromptInput
            accept=".csv,.xlsx,.xls,.docx,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onSubmit={handleSubmit}
            onError={(err) => {
              const reason =
                err.code === "accept"
                  ? "暂不支持该文件类型，请选择 CSV / Excel / Word / 文本文件"
                  : err.code === "max_file_size"
                    ? "文件超过大小限制，未能添加附件"
                    : "附件数量超出限制，部分文件未添加"
              toast.error(reason)
            }}
          >
            <PromptInputHeader>
              <PromptInputAttachmentsPreview />
            </PromptInputHeader>
            <PromptInputTextarea
              placeholder={historyLoaded ? "输入消息..." : "正在加载历史消息..."}
              disabled={!historyLoaded}
            />
            <PromptInputFooter>
              <PromptInputTools>
                <PromptInputAttachmentButton disabled={!historyLoaded} />
                <ModelSelector>
                  <ModelSelectorTrigger
                    render={
                      <PromptInputButton
                        tooltip="切换模型"
                        disabled={!historyLoaded}
                        aria-label="切换模型"
                      />
                    }
                  >
                    <span className="max-w-24 truncate text-xs">{modelName}</span>
                    <ChevronDown className="size-3 shrink-0 opacity-50" />
                  </ModelSelectorTrigger>
                  <ModelSelectorContent title="选择模型">
                    <ModelSelectorInput placeholder="搜索模型..." />
                    <ModelSelectorList>
                      <ModelSelectorEmpty>未找到模型</ModelSelectorEmpty>
                      {(() => {
                        const providers = [...new Set(models.map(m => m.providerId))]
                        return providers.map((provider, i) => (
                          <div key={provider}>
                            {i > 0 && <ModelSelectorSeparator />}
                            <ModelSelectorGroup heading={provider}>
                              {models
                                .filter(m => m.providerId === provider)
                                .map(m => (
                                  <ModelSelectorItem
                                    key={m.id}
                                    value={`${m.name} ${m.modelId} ${m.providerId}`}
                                    onSelect={() => {
                                      setModel(m.id)
                                      setModelName(m.name)
                                    }}
                                  >
                                    <span className="flex size-5 shrink-0 items-center justify-center rounded bg-muted text-[10px] font-semibold text-muted-foreground uppercase">
                                      {m.providerId.slice(0, 2)}
                                    </span>
                                    <ModelSelectorName>{m.name}</ModelSelectorName>
                                    {m.id === model && (
                                      <span className="text-xs text-muted-foreground">✓</span>
                                    )}
                                  </ModelSelectorItem>
                                ))}
                            </ModelSelectorGroup>
                          </div>
                        ))
                      })()}
                    </ModelSelectorList>
                  </ModelSelectorContent>
                </ModelSelector>
              </PromptInputTools>
              <PromptInputSubmit status={status} onStop={stop} disabled={!historyLoaded} />
            </PromptInputFooter>
          </PromptInput>
        </PromptInputProvider>
      </div>

      {(error || inputError) && (
        <div className="flex items-center justify-between gap-3 px-4 py-2 text-sm text-destructive bg-destructive/10">
          <span>{inputError || "消息未发送，输入内容已保留，可直接重试"}</span>
          {error && lastSubmittedText != null && (
            <Button variant="outline" size="xs" onClick={handleRetry}>
              重试
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
