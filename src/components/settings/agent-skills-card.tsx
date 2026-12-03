"use client";

import { BookOpen, Bot, Download, FileCode, FilePenLine } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

interface AgentSkillsCardProps {
  /** 系统对外地址（NEXTAUTH_URL），用于拼装给 Agent 的环境变量示例 */
  baseUrl: string;
}

const SKILLS = [
  {
    file: "docx-generate-skill.zip",
    name: "docx-generate",
    icon: FileCode,
    description: "生成文档：对 Agent 说“帮我出一份请假单”，它自动选模板、填写、校验并保存 docx。",
    token: "读写令牌",
  },
  {
    file: "docx-templatize-skill.zip",
    name: "docx-templatize",
    icon: FilePenLine,
    description: "制作模板：把现有 Word 改造成系统模板，上传并配置；发布前会征求你的确认。",
    token: "管理员的读写令牌",
  },
];

/** Agent 技能下载与接入说明：供 Coding Agent 通过开放接口调用本系统。 */
export function AgentSkillsCard({ baseUrl }: AgentSkillsCardProps) {
  const envTemplate = `IDRL_API_URL=${baseUrl}\nIDRL_API_TOKEN=idrl_你的Token`;

  const copyEnv = async () => {
    // 内网 HTTP 部署下 Clipboard API 可能不可用，退回 execCommand 方案
    try {
      await navigator.clipboard.writeText(envTemplate);
      toast.success("已复制环境变量模板");
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = envTemplate;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand("copy");
      textarea.remove();
      if (copied) {
        toast.success("已复制环境变量模板");
      } else {
        toast.error("复制失败，请手动选中代码框中的文本复制");
      }
    }
  };

  return (
    <div>
      <div className="mb-4">
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <Bot className="h-5 w-5 text-muted-foreground" />
          Agent 技能
        </h2>
        <p className="text-sm text-muted-foreground mt-1">
          下载技能包交给本机的 Coding Agent（ZCode、Claude Code
          等），配好环境变量后即可让它代你选用模板生成文档，或制作并发布模板。
        </p>
      </div>

      <div className="space-y-2 mb-5">
        {SKILLS.map((skill) => (
          <div
            key={skill.file}
            className="flex items-center gap-3 rounded-md border border-border px-3 py-2.5"
          >
            <skill.icon className="h-4 w-4 shrink-0 text-blue-500" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {skill.name}
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  需{skill.token}
                </span>
              </p>
              <p className="text-xs text-muted-foreground truncate">
                {skill.description}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 shrink-0"
              nativeButton={false}
              render={<a href={`/skills/${skill.file}`} download />}
            >
              <Download className="h-4 w-4" />
              下载
            </Button>
          </div>
        ))}
      </div>

      <div className="space-y-2.5 text-sm">
        <p className="font-medium">接入步骤</p>
        <ol className="list-decimal list-inside space-y-1.5 text-muted-foreground">
          <li>下载上方技能包，按你的 Agent 工具说明放入其技能目录（如 .agents/skills/）。</li>
          <li>
            为 Agent 设置环境变量（Token 使用本页上方创建的
            <span className="text-foreground mx-1">idrl_</span>开头的令牌）：
            <div className="mt-1.5 flex items-center gap-2">
              <code className="flex-1 p-2.5 bg-muted rounded text-xs font-mono whitespace-pre-line break-all">
                {envTemplate}
              </code>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => void copyEnv()}
              >
                复制
              </Button>
            </div>
          </li>
          <li>
            对 Agent 说出需求即可，例如“帮我出一份请假单”或“把这份 Word
            做成模板并上传”。
          </li>
        </ol>
        <p className="text-xs text-muted-foreground flex items-center gap-1">
          <BookOpen className="h-3.5 w-3.5" />
          完整接口说明：<a
            className="underline hover:text-foreground"
            href="/api/v1/openapi.json"
            target="_blank"
            rel="noreferrer"
          >
            /api/v1/openapi.json
          </a>
          ；使用指南见
          <a
            className="underline hover:text-foreground"
            href="https://zweien.github.io/docx-template-system/guide/open-api"
            target="_blank"
            rel="noreferrer"
          >
            在线文档「开放接口」
          </a>
        </p>
      </div>
    </div>
  );
}
