"use client";

import { useEffect, useState } from "react";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface CategoryOption {
  id: string;
  name: string;
}

interface CategorySelectProps {
  value: string | null;
  onChange: (value: string | null) => void;
}

/** 分类选择：可搜索过滤，输入新名称可直接创建（与标签的交互一致）。 */
export function CategorySelect({ value, onChange }: CategorySelectProps) {
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch("/api/categories");
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data.success) {
          setCategories(data.data);
        }
      } catch {
        // silently fail
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, []);

  const selected = categories.find((c) => c.id === value) ?? null;
  const trimmed = query.trim();
  const exactExists = categories.some((c) => c.name === trimmed);

  const handleCreate = async () => {
    if (!trimmed || creating) return;
    setCreating(true);
    try {
      const res = await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, sortOrder: categories.length }),
      });
      const data = await res.json();
      if (!res.ok || !data?.data?.id) {
        throw new Error(data?.error?.message || "创建分类失败");
      }
      const created = data.data as CategoryOption;
      setCategories((prev) => [...prev, created]);
      onChange(created.id);
      setQuery("");
      setOpen(false);
      toast.success(`分类「${created.name}」已创建`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "创建分类失败");
    } finally {
      setCreating(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={(v) => { setOpen(v); if (!v) setQuery(""); }}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            className="w-full justify-between font-normal"
            disabled={loading}
          >
            {selected ? selected.name : loading ? "加载中..." : "选择或输入新分类"}
            <ChevronsUpDown className="h-4 w-4 opacity-50" />
          </Button>
        }
      />
      <PopoverContent className="w-[260px] p-0" align="start">
        <Command shouldFilter={true}>
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder="搜索或输入新分类名…"
          />
          <CommandList>
            <CommandEmpty>
              {trimmed ? "未找到，可在下方创建" : "暂无分类"}
            </CommandEmpty>
            <CommandGroup>
              {categories
                .filter((c) => !trimmed || c.name.includes(trimmed))
                .map((cat) => (
                  <CommandItem
                    key={cat.id}
                    value={cat.name}
                    onSelect={() => {
                      onChange(cat.id);
                      setQuery("");
                      setOpen(false);
                    }}
                  >
                    <Check className={cn("h-4 w-4", value === cat.id ? "opacity-100" : "opacity-0")} />
                    {cat.name}
                  </CommandItem>
                ))}
            </CommandGroup>
            {trimmed && !exactExists && (
              <CommandGroup>
                <CommandItem
                  value={`__create__${trimmed}`}
                  onSelect={handleCreate}
                  disabled={creating}
                >
                  <Plus className="h-4 w-4" />
                  创建分类「{trimmed}」
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
