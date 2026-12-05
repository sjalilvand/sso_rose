"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  KeyRound,
  Plus,
  Loader2,
  Copy,
  CheckCircle2,
  Trash2,
  RefreshCw,
  Activity,
  Waypoints,
  ScrollText,
  BookOpen,
  ShieldCheck,
  Server,
} from "lucide-react";
import { toast } from "sonner";
import { formatShortJalali } from "@/lib/jalali";

interface ClientRow {
  id: string;
  name: string;
  systemId: string | null;
  keyPrefix: string;
  scopes: string;
  rateLimitMin: number;
  isActive: boolean;
  requestCount: number;
  lastUsedAt: string | null;
  createdAt: string;
  system: { id: string; name: string } | null;
}

interface RouteRow {
  id: string;
  method: string;
  path: string;
  targetPath: string;
  scope: string;
  description: string;
  isActive: boolean;
}

interface ServiceRow {
  id: string;
  slug: string;
  name: string;
  baseUrl: string;
  description: string;
  systemId: string | null;
  authType: string;
  authHeader: string;
  authValue: string;
  timeoutMs: number;
  isActive: boolean;
  lastCheckAt: string | null;
  checkStatus: string;
  routes: RouteRow[];
}

interface LogRow {
  id: string;
  clientKey: string;
  serviceId: string | null;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  ip: string;
  error: string;
  createdAt: string;
  service: { slug: string; name: string } | null;
}

const FALLBACK_SCOPES = [
  { key: "users:read", label: "خواندن کاربران" },
  { key: "users:write", label: "ایجاد و ویرایش کاربران" },
  { key: "centers:read", label: "خواندن مراکز و کلینیک‌ها" },
  { key: "centers:write", label: "ایجاد و ویرایش مراکز" },
  { key: "basicinfo:read", label: "خواندن اطلاعات پایه" },
  { key: "gateway:call", label: "فراخوانی سرویس‌ها از گیت‌وی" },
];

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const AUTH_TYPES = [
  { value: "NONE", label: "بدون احراز" },
  { value: "HEADER", label: "هدر سفارشی" },
  { value: "BEARER", label: "Bearer توکن" },
];

export default function ApiManagerPage() {
  const [tab, setTab] = useState("clients");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [clients, setClients] = useState<ClientRow[]>([]);
  const [scopes, setScopes] = useState(FALLBACK_SCOPES);
  const [systems, setSystems] = useState<{ id: string; name: string }[]>([]);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [logFilter, setLogFilter] = useState("");

  // دیالوگ صدور کلید
  const [clientOpen, setClientOpen] = useState(false);
  const [cName, setCName] = useState("");
  const [cSystem, setCSystem] = useState("");
  const [cScopes, setCScopes] = useState<string[]>([]);
  const [cRate, setCRate] = useState("120");
  const [issuedKey, setIssuedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // دیالوگ سرویس
  const [serviceOpen, setServiceOpen] = useState(false);
  const [editingService, setEditingService] = useState<ServiceRow | null>(null);
  const [sSlug, setSSlug] = useState("");
  const [sName, setSName] = useState("");
  const [sBase, setSBase] = useState("");
  const [sDesc, setSDesc] = useState("");
  const [sSystem, setSSystem] = useState("");
  const [sAuth, setSAuth] = useState("NONE");
  const [sAuthHeader, setSAuthHeader] = useState("X-Api-Key");
  const [sAuthValue, setSAuthValue] = useState("");
  const [sTimeout, setSTimeout] = useState("15000");
  const [checkingSvc, setCheckingSvc] = useState<string | null>(null);

  // دیالوگ مسیر
  const [routeOpen, setRouteOpen] = useState(false);
  const [rService, setRService] = useState("");
  const [rMethod, setRMethod] = useState("GET");
  const [rPath, setRPath] = useState("");
  const [rTarget, setRTarget] = useState("");
  const [rScope, setRScope] = useState("");
  const [rDesc, setRDesc] = useState("");

  const load = async () => {
    try {
      const [cRes, sRes] = await Promise.all([
        api<{ clients: ClientRow[]; scopes: { key: string; label: string }[] }>("/api/admin/api-clients"),
        api<{ services: ServiceRow[]; systems: { id: string; name: string }[] }>("/api/admin/api-services"),
      ]);
      setClients(cRes.clients);
      setScopes(cRes.scopes);
      setServices(sRes.services);
      setSystems(sRes.systems);
      await loadLogs();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const loadLogs = async () => {
    try {
      const q = logFilter ? `&status=${logFilter}` : "";
      const res = await api<{ logs: LogRow[] }>(`/api/admin/api-logs?limit=100${q}`);
      setLogs(res.logs);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loading) loadLogs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logFilter]);

  // ---------- کلیدهای API ----------
  async function issueKey() {
    if (!cName.trim()) return toast.error("نام فراخوان الزامی است");
    if (!cScopes.length) return toast.error("حداقل یک دسترسی انتخاب کنید");
    setBusy(true);
    try {
      const res = await api<{ apiKey: string }>("/api/admin/api-clients", {
        method: "POST",
        body: { name: cName, systemId: cSystem || null, scopes: cScopes, rateLimitMin: Number(cRate) || 120 },
      });
      setIssuedKey(res.apiKey);
      setClientOpen(false);
      setCName("");
      setCSystem("");
      setCScopes([]);
      setCRate("120");
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleClient(c: ClientRow, isActive: boolean) {
    try {
      await api(`/api/admin/api-clients/${c.id}`, { method: "PATCH", body: { isActive } });
      toast.success(isActive ? "کلید فعال شد" : "کلید غیرفعال شد");
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function deleteClient(c: ClientRow) {
    if (!confirm(`حذف کلید «${c.name}»؟ همه فراخوانی‌های این سامانه با این کلید بلافاصله رد می‌شود.`)) return;
    try {
      await api(`/api/admin/api-clients/${c.id}`, { method: "DELETE" });
      toast.success("کلید حذف شد");
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  // ---------- سرویس‌های بالادست ----------
  function openNewService() {
    setEditingService(null);
    setSSlug("");
    setSName("");
    setSBase("");
    setSDesc("");
    setSSystem("");
    setSAuth("NONE");
    setSAuthHeader("X-Api-Key");
    setSAuthValue("");
    setSTimeout("15000");
    setServiceOpen(true);
  }

  function openEditService(s: ServiceRow) {
    setEditingService(s);
    setSSlug(s.slug);
    setSName(s.name);
    setSBase(s.baseUrl);
    setSDesc(s.description);
    setSSystem(s.systemId || "");
    setSAuth(s.authType);
    setSAuthHeader(s.authHeader);
    setSAuthValue(s.authValue);
    setSTimeout(String(s.timeoutMs));
    setServiceOpen(true);
  }

  async function saveService() {
    if (!sName.trim() || !sBase.trim()) return toast.error("نام و نشانی پایه الزامی است");
    if (!editingService && !/^[a-z0-9][a-z0-9-]*$/.test(sSlug)) {
      return toast.error("نام کوتاه فقط حروف انگلیسی کوچک، رقم و خط تیره است");
    }
    setBusy(true);
    try {
      const body = {
        name: sName,
        baseUrl: sBase,
        description: sDesc,
        systemId: sSystem || null,
        authType: sAuth,
        authHeader: sAuthHeader,
        authValue: sAuthValue,
        timeoutMs: Number(sTimeout) || 15000,
      };
      if (editingService) {
        await api(`/api/admin/api-services/${editingService.id}`, { method: "PATCH", body });
        toast.success("سرویس به‌روزرسانی شد");
      } else {
        await api("/api/admin/api-services", { method: "POST", body: { ...body, slug: sSlug } });
        toast.success("سرویس ثبت شد — حالا مسیرهای گیت‌وی را تعریف کنید");
      }
      setServiceOpen(false);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function checkService(s: ServiceRow) {
    setCheckingSvc(s.id);
    try {
      const res = await api<{ checkStatus: string }>(`/api/admin/api-services/${s.id}/check`, { method: "POST", body: {} });
      toast.info(res.checkStatus);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setCheckingSvc(null);
    }
  }

  async function toggleService(s: ServiceRow, isActive: boolean) {
    try {
      await api(`/api/admin/api-services/${s.id}`, { method: "PATCH", body: { isActive } });
      toast.success(isActive ? "سرویس فعال شد" : "سرویس غیرفعال شد");
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function deleteService(s: ServiceRow) {
    if (!confirm(`حذف سرویس «${s.name}» و ${s.routes.length} مسیر آن؟`)) return;
    try {
      await api(`/api/admin/api-services/${s.id}`, { method: "DELETE" });
      toast.success("سرویس حذف شد");
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  // ---------- مسیرهای گیت‌وی ----------
  async function saveRoute() {
    if (!rService) return toast.error("انتخاب سرویس الزامی است");
    if (!rPath.trim() || !rTarget.trim()) return toast.error("مسیر عمومی و مسیر مقصد الزامی است");
    setBusy(true);
    try {
      await api("/api/admin/api-routes", {
        method: "POST",
        body: { serviceId: rService, method: rMethod, path: rPath, targetPath: rTarget, scope: rScope === "none" ? "" : rScope, description: rDesc },
      });
      toast.success("مسیر گیت‌وی ثبت شد");
      setRouteOpen(false);
      setRService("");
      setRMethod("GET");
      setRPath("");
      setRTarget("");
      setRScope("");
      setRDesc("");
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleRoute(r: RouteRow, isActive: boolean) {
    try {
      await api(`/api/admin/api-routes/${r.id}`, { method: "PATCH", body: { isActive } });
      toast.success(isActive ? "مسیر فعال شد" : "مسیر غیرفعال شد");
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function deleteRoute(r: RouteRow) {
    if (!confirm(`حذف مسیر ${r.method} /${r.path}؟`)) return;
    try {
      await api(`/api/admin/api-routes/${r.id}`, { method: "DELETE" });
      toast.success("مسیر حذف شد");
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  const scopeLabel = (key: string) => scopes.find((s) => s.key === key)?.label || key;

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto space-y-4">
        <Skeleton className="h-16 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 animate-fade-up">
        <div>
          <h1 className="text-xl md:text-2xl font-bold flex items-center gap-2">
            <Waypoints className="size-6 text-primary" />
            مدیریت API (سامانه واسط سرویس‌ها)
          </h1>
          <p className="text-sm text-muted-foreground mt-1 leading-7">
            صدور کلید API برای سامانه‌های متصل، ثبت سرویس‌های بالادست، تعریف مسیرهای گیت‌وی و پایش
            درخواست‌ها — همه‌ی سرویس‌های رز هاب از یک نقطه مدیریت و توزیع می‌شوند.
          </p>
        </div>
        <Link href="/api/ext/v1/openapi.json" target="_blank">
          <Button variant="outline">
            <BookOpen className="size-4" /> مشخصات OpenAPI
          </Button>
        </Link>
      </div>

      <Tabs value={tab} onValueChange={setTab} dir="rtl">
        <TabsList className="grid grid-cols-2 md:grid-cols-5 w-full h-auto">
          <TabsTrigger value="clients" className="gap-1.5 text-xs">
            <KeyRound className="size-3.5" /> کلیدهای API
          </TabsTrigger>
          <TabsTrigger value="services" className="gap-1.5 text-xs">
            <Server className="size-3.5" /> سرویس‌های بالادست
          </TabsTrigger>
          <TabsTrigger value="routes" className="gap-1.5 text-xs">
            <Waypoints className="size-3.5" /> مسیرهای گیت‌وی
          </TabsTrigger>
          <TabsTrigger value="logs" className="gap-1.5 text-xs">
            <ScrollText className="size-3.5" /> لاگ درخواست‌ها
          </TabsTrigger>
          <TabsTrigger value="docs" className="gap-1.5 text-xs">
            <BookOpen className="size-3.5" /> راهنمای استفاده
          </TabsTrigger>
        </TabsList>

        {/* ---------- کلیدهای API ---------- */}
        <TabsContent value="clients" className="space-y-4 mt-4">
          <div className="flex justify-between items-center">
            <p className="text-xs text-muted-foreground leading-6">
              هر کلید مخصوص یک سامانه است؛ فقط هنگام صدور یک‌بار نمایش داده می‌شود و در پایگاه داده هش آن ذخیره می‌گردد.
            </p>
            <Button onClick={() => { setClientOpen(true); setCopied(false); }}>
              <Plus className="size-4" /> صدور کلید جدید
            </Button>
          </div>
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>فراخوان</TableHead>
                    <TableHead>کلید</TableHead>
                    <TableHead className="hidden md:table-cell">دسترسی‌ها</TableHead>
                    <TableHead className="hidden lg:table-cell">فراخوانی‌ها</TableHead>
                    <TableHead className="hidden lg:table-cell">آخرین استفاده</TableHead>
                    <TableHead>فعال</TableHead>
                    <TableHead className="w-10"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {clients.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center text-xs text-muted-foreground py-8">
                        هنوز کلیدی صادر نشده است.
                      </TableCell>
                    </TableRow>
                  )}
                  {clients.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell>
                        <div className="font-medium text-sm">{c.name}</div>
                        {c.system && <div className="text-[10px] text-muted-foreground">سامانه: {c.system.name}</div>}
                      </TableCell>
                      <TableCell>
                        <code dir="ltr" className="text-[10px] font-mono bg-muted/70 rounded-lg px-2 py-1">{c.keyPrefix}…</code>
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <div className="flex flex-wrap gap-1 max-w-56">
                          {c.scopes.split(",").filter(Boolean).map((sc) => (
                            <Badge key={sc} variant="secondary" className="text-[9px]">{scopeLabel(sc)}</Badge>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="hidden lg:table-cell text-xs">{c.requestCount}</TableCell>
                      <TableCell className="hidden lg:table-cell text-xs text-muted-foreground">
                        {c.lastUsedAt ? formatShortJalali(new Date(c.lastUsedAt)) : "—"}
                      </TableCell>
                      <TableCell>
                        <Switch checked={c.isActive} onCheckedChange={(v) => toggleClient(c, v)} />
                      </TableCell>
                      <TableCell>
                        <Button variant="ghost" size="icon" className="size-8 text-red-600" aria-label="حذف کلید" onClick={() => deleteClient(c)}>
                          <Trash2 className="size-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------- سرویس‌های بالادست ---------- */}
        <TabsContent value="services" className="space-y-4 mt-4">
          <div className="flex justify-between items-center">
            <p className="text-xs text-muted-foreground leading-6">
              هر سرویس یک API بیرونی است که از طریق گیت‌وی در دسترس سایر سامانه‌ها قرار می‌گیرد.
            </p>
            <Button onClick={openNewService}>
              <Plus className="size-4" /> ثبت سرویس جدید
            </Button>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            {services.length === 0 && (
              <Card>
                <CardContent className="py-10 text-center text-xs text-muted-foreground">
                  هنوز سرویسی ثبت نشده است.
                </CardContent>
              </Card>
            )}
            {services.map((s) => (
              <Card key={s.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-center gap-2">
                    <Server className="size-8 p-1.5 rounded-xl bg-primary/10 text-primary" />
                    <div className="flex-1 min-w-0">
                      <CardTitle className="text-sm">{s.name}</CardTitle>
                      <code dir="ltr" className="text-[10px] text-muted-foreground font-mono block truncate">/api/gateway/{s.slug}/…</code>
                    </div>
                    <Switch checked={s.isActive} onCheckedChange={(v) => toggleService(s, v)} />
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  <a dir="ltr" href={s.baseUrl} target="_blank" rel="noopener noreferrer" className="text-[10px] font-mono text-muted-foreground hover:text-primary block truncate">{s.baseUrl}</a>
                  {s.description && <p className="text-xs text-muted-foreground leading-6">{s.description}</p>}
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>{s.routes.length} مسیر — احراز: {AUTH_TYPES.find((a) => a.value === s.authType)?.label}</span>
                    {s.checkStatus && <span>{s.checkStatus}</span>}
                  </div>
                  <div className="flex gap-1.5 flex-wrap">
                    <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => openEditService(s)}>
                      <RefreshCw className="size-3" /> ویرایش
                    </Button>
                    <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => checkService(s)} disabled={checkingSvc === s.id}>
                      {checkingSvc === s.id ? <Loader2 className="size-3 animate-spin" /> : <Activity className="size-3" />} بررسی سلامت
                    </Button>
                    <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => { setRService(s.id); setTab("routes"); setRouteOpen(true); }}>
                      <Plus className="size-3" /> مسیر جدید
                    </Button>
                    <Button variant="ghost" size="sm" className="h-7 text-[11px] text-red-600" onClick={() => deleteService(s)}>
                      <Trash2 className="size-3" /> حذف
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* ---------- مسیرهای گیت‌وی ---------- */}
        <TabsContent value="routes" className="space-y-4 mt-4">
          <div className="flex justify-between items-center">
            <p className="text-xs text-muted-foreground leading-6">
              هر مسیر نگاشت یک آدرس عمومی در گیت‌وی به آدرس مقصد در سرویس بالادست است — مثل مسیر <code dir="ltr">users/:id</code> به <code dir="ltr">api/v2/users/:id</code>.
            </p>
            <Button onClick={() => setRouteOpen(true)}>
              <Plus className="size-4" /> مسیر جدید
            </Button>
          </div>
          {services.every((s) => s.routes.length === 0) && (
            <Card>
              <CardContent className="py-10 text-center text-xs text-muted-foreground">
                هنوز مسیری تعریف نشده است.
              </CardContent>
            </Card>
          )}
          {services.filter((s) => s.routes.length > 0).map((s) => (
            <Card key={s.id}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Server className="size-4 text-primary" /> {s.name}
                  <code dir="ltr" className="text-[10px] text-muted-foreground font-mono">/api/gateway/{s.slug}/…</code>
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0 pb-2">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>متد</TableHead>
                      <TableHead>مسیر عمومی</TableHead>
                      <TableHead>مقصد در سرویس</TableHead>
                      <TableHead className="hidden md:table-cell">دسترسی لازم</TableHead>
                      <TableHead>فعال</TableHead>
                      <TableHead className="w-10"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {s.routes.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell>
                          <Badge variant="outline" className="text-[10px] font-mono">{r.method}</Badge>
                        </TableCell>
                        <TableCell><code dir="ltr" className="text-[10px] font-mono">/{r.path}</code></TableCell>
                        <TableCell><code dir="ltr" className="text-[10px] font-mono text-muted-foreground">/{r.targetPath}</code></TableCell>
                        <TableCell className="hidden md:table-cell text-[10px] text-muted-foreground">
                          {r.scope ? scopeLabel(r.scope) : "فقط کلید فعال"}
                        </TableCell>
                        <TableCell><Switch checked={r.isActive} onCheckedChange={(v) => toggleRoute(r, v)} /></TableCell>
                        <TableCell>
                          <Button variant="ghost" size="icon" className="size-8 text-red-600" aria-label="حذف مسیر" onClick={() => deleteRoute(r)}>
                            <Trash2 className="size-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* ---------- لاگ درخواست‌ها ---------- */}
        <TabsContent value="logs" className="space-y-4 mt-4">
          <div className="flex justify-between items-center flex-wrap gap-2">
            <p className="text-xs text-muted-foreground">آخرین ۱۰۰ درخواست ثبت‌شده در گیت‌وی و وب‌سرویس‌های کلیددار.</p>
            <div className="flex gap-1.5">
              {[["", "همه"], ["ok", "موفق"], ["4xx", "خطای ۴xx"], ["5xx", "خطای ۵xx"]].map(([v, l]) => (
                <Button key={v} variant={logFilter === v ? "default" : "outline"} size="sm" className="h-7 text-[11px]" onClick={() => setLogFilter(v)}>
                  {l}
                </Button>
              ))}
            </div>
          </div>
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>زمان</TableHead>
                    <TableHead>متد</TableHead>
                    <TableHead>مسیر</TableHead>
                    <TableHead>وضعیت</TableHead>
                    <TableHead className="hidden md:table-cell">مدت</TableHead>
                    <TableHead className="hidden md:table-cell">فراخوان</TableHead>
                    <TableHead className="hidden lg:table-cell">IP</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center text-xs text-muted-foreground py-8">لاگی ثبت نشده است.</TableCell>
                    </TableRow>
                  )}
                  {logs.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="text-[10px] text-muted-foreground">{formatShortJalali(new Date(l.createdAt))}</TableCell>
                      <TableCell><Badge variant="outline" className="text-[10px] font-mono">{l.method}</Badge></TableCell>
                      <TableCell><code dir="ltr" className="text-[10px] font-mono block max-w-72 truncate">{l.path}</code></TableCell>
                      <TableCell>
                        <span className={`text-[10px] font-medium ${l.status >= 500 ? "text-red-600" : l.status >= 400 ? "text-amber-600" : "text-emerald-600"}`}>
                          {l.status}
                        </span>
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-[10px] text-muted-foreground">{l.durationMs}ms</TableCell>
                      <TableCell className="hidden md:table-cell">
                        <code dir="ltr" className="text-[10px] font-mono">{l.clientKey || (l.service ? l.service.slug : "—")}</code>
                      </TableCell>
                      <TableCell className="hidden lg:table-cell text-[10px] text-muted-foreground">{l.ip}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------- راهنمای استفاده ---------- */}
        <TabsContent value="docs" className="space-y-4 mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm flex items-center gap-2">
                <ShieldCheck className="size-4 text-primary" /> احراز هویت فراخوانی‌ها
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs leading-7 space-y-2">
              <p>
                وب‌سرویس‌های رز هاب با کلید API احراز می‌شوند. کلید را در هدر <code dir="ltr">Authorization: Bearer &lt;key&gt;</code> یا
                <code dir="ltr" className="mx-1">X-API-Key</code> بفرستید. هر کلید فقط دسترسی‌های انتخاب‌شده در زمان صدور را دارد و سقف نرخ آن قابل تنظیم است.
              </p>
              <pre dir="ltr" className="bg-muted/70 rounded-xl p-3 text-[11px] overflow-x-auto">{`curl -H "Authorization: Bearer rh_xxx.yyy" \\
  http://<server>:8082/api/ext/v1/me`}</pre>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">وب‌سرویس‌های آماده (نسخه ۱)</CardTitle>
            </CardHeader>
            <CardContent className="text-xs leading-7 space-y-2">
              <p>
                کاربران: <code dir="ltr">GET|POST /api/ext/v1/users</code> و <code dir="ltr">GET|PATCH|DELETE /api/ext/v1/users/{"{id|کد ملی}"}</code> —
                مراکز: <code dir="ltr">GET|POST /api/ext/v1/centers</code> و <code dir="ltr">GET|PATCH /api/ext/v1/centers/{"{id|code}"}</code> —
                اطلاعات پایه: <code dir="ltr">GET /api/ext/v1/basic-info</code>.
              </p>
              <pre dir="ltr" className="bg-muted/70 rounded-xl p-3 text-[11px] overflow-x-auto">{`curl -H "Authorization: Bearer rh_xxx.yyy" \\
  "http://<server>:8082/api/ext/v1/users?role=THERAPIST&limit=20"`}</pre>
              <p>مشخصات کامل و قابل بارگذاری در Postman/Swagger: <Link href="/api/ext/v1/openapi.json" target="_blank" className="text-primary hover:underline">/api/ext/v1/openapi.json</Link></p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">گیت‌وی سرویس‌ها (API Manager)</CardTitle>
            </CardHeader>
            <CardContent className="text-xs leading-7 space-y-2">
              <p>
                مسیرهای تعریف‌شده در تب «مسیرهای گیت‌وی» از این آدرس در دسترس‌اند:
                <code dir="ltr" className="mx-1">/api/gateway/{"{serviceSlug}"}/{"{path}"}</code>
                فراخوان با کلید دارای دسترسی <code dir="ltr">gateway:call</code> یا با نشست کاربر پنل.
              </p>
              <pre dir="ltr" className="bg-muted/70 rounded-xl p-3 text-[11px] overflow-x-auto">{`curl -H "Authorization: Bearer rh_xxx.yyy" \\
  "http://<server>:8082/api/gateway/technorz/attendance/today?date=1404-09-14"`}</pre>
              <p>
                پاسخ گیت‌وی همان پاسخ سرویس بالادست است با هدرهای اضافه <code dir="ltr">x-rose-gateway</code> و <code dir="ltr">x-rose-upstream-status</code>؛
                سرویس بالادست هم فراخوان را با هدرهای <code dir="ltr">x-rose-client</code> و <code dir="ltr">x-rose-user</code> می‌بیند.
              </p>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* ---------- دیالوگ صدور کلید ---------- */}
      <Dialog open={clientOpen} onOpenChange={setClientOpen}>
        <DialogContent className="sm:max-w-md" dir="rtl">
          <DialogHeader>
            <DialogTitle>صدور کلید API جدید</DialogTitle>
            <DialogDescription>نام فراخوان و دسترسی‌های لازم را انتخاب کنید؛ کلید فقط یک‌بار نمایش داده می‌شود.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>نام فراخوان (سامانه مصرف‌کننده)</Label>
              <Input placeholder="مثلاً: سامانه حضور و غیاب تکنورز" value={cName} onChange={(e) => setCName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>سامانه مرتبط (اختیاری)</Label>
              <Select dir="rtl" value={cSystem} onValueChange={setCSystem}>
                <SelectTrigger><SelectValue placeholder="بدون پیوند با سامانه" /></SelectTrigger>
                <SelectContent>
                  {systems.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>دسترسی‌ها</Label>
              <div className="grid grid-cols-1 gap-2">
                {scopes.map((sc) => (
                  <label key={sc.key} className="flex items-center gap-2 text-xs cursor-pointer">
                    <Checkbox
                      checked={cScopes.includes(sc.key)}
                      onCheckedChange={(v) => setCScopes((p) => (v ? [...p, sc.key] : p.filter((x) => x !== sc.key)))}
                    />
                    <span>{sc.label}</span>
                    <code dir="ltr" className="text-[9px] text-muted-foreground font-mono">{sc.key}</code>
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label>سقف درخواست در دقیقه</Label>
              <Input dir="ltr" className="text-left" value={cRate} onChange={(e) => setCRate(e.target.value)} />
            </div>
            <Button className="w-full" onClick={issueKey} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : "صدور کلید"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ---------- نمایش کلید صادرشده ---------- */}
      <Dialog open={!!issuedKey} onOpenChange={(o) => !o && setIssuedKey(null)}>
        <DialogContent className="sm:max-w-md" dir="rtl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="size-5 text-emerald-600" /> کلید صادر شد
            </DialogTitle>
            <DialogDescription>
              این کلید فقط همین حالا نمایش داده می‌شود؛ پس از بستن این پنجره امکان مشاهده مجدد آن نیست. آن را در جای امن با تیم فنی سامانه مصرف‌کننده هماهنگ کنید.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <code dir="ltr" className="flex-1 text-left text-[11px] bg-muted/70 rounded-xl px-3 py-2 font-mono break-all">{issuedKey}</code>
              <Button
                variant="outline"
                size="icon"
                className="size-9 shrink-0"
                aria-label="کپی کلید"
                onClick={async () => {
                  await navigator.clipboard.writeText(issuedKey || "");
                  setCopied(true);
                  toast.success("کلید کپی شد");
                }}
              >
                {copied ? <CheckCircle2 className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
              </Button>
            </div>
            <Button className="w-full" onClick={() => setIssuedKey(null)}>بستن — کلید را ذخیره کرده‌ام</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ---------- دیالوگ سرویس ---------- */}
      <Dialog open={serviceOpen} onOpenChange={setServiceOpen}>
        <DialogContent className="sm:max-w-md" dir="rtl">
          <DialogHeader>
            <DialogTitle>{editingService ? "ویرایش سرویس" : "ثبت سرویس بالادست"}</DialogTitle>
            <DialogDescription>
              نشانی پایه API سامانه دیگر و نحوه احراز رز هاب در برابر آن را وارد کنید.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>نام کوتاه (slug) — در مسیر گیت‌وی</Label>
              <Input dir="ltr" className="text-left" placeholder="technorz" value={sSlug} disabled={!!editingService} onChange={(e) => setSSlug(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>نام نمایشی</Label>
              <Input placeholder="مثلاً: API حضور و غیاب" value={sName} onChange={(e) => setSName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>نشانی پایه</Label>
              <Input dir="ltr" className="text-left" placeholder="http://host:port" value={sBase} onChange={(e) => setSBase(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>توضیح</Label>
              <Input value={sDesc} onChange={(e) => setSDesc(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>سامانه مرتبط (اختیاری)</Label>
              <Select dir="rtl" value={sSystem} onValueChange={setSSystem}>
                <SelectTrigger><SelectValue placeholder="بدون پیوند" /></SelectTrigger>
                <SelectContent>
                  {systems.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>نوع احراز در برابر سرویس بالادست</Label>
              <Select dir="rtl" value={sAuth} onValueChange={setSAuth}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {AUTH_TYPES.map((a) => (
                    <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {sAuth === "HEADER" && (
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-2">
                  <Label>نام هدر</Label>
                  <Input dir="ltr" className="text-left" value={sAuthHeader} onChange={(e) => setSAuthHeader(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>مقدار هدر</Label>
                  <Input dir="ltr" className="text-left" value={sAuthValue} onChange={(e) => setSAuthValue(e.target.value)} />
                </div>
              </div>
            )}
            {sAuth === "BEARER" && (
              <div className="space-y-2">
                <Label>توکن Bearer</Label>
                <Input dir="ltr" className="text-left" value={sAuthValue} onChange={(e) => setSAuthValue(e.target.value)} />
              </div>
            )}
            <div className="space-y-2">
              <Label>مهلت پاسخ (میلی‌ثانیه)</Label>
              <Input dir="ltr" className="text-left" value={sTimeout} onChange={(e) => setSTimeout(e.target.value)} />
            </div>
            <Button className="w-full" onClick={saveService} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : editingService ? "ذخیره تغییرات" : "ثبت سرویس"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ---------- دیالوگ مسیر ---------- */}
      <Dialog open={routeOpen} onOpenChange={setRouteOpen}>
        <DialogContent className="sm:max-w-md" dir="rtl">
          <DialogHeader>
            <DialogTitle>تعریف مسیر گیت‌وی</DialogTitle>
            <DialogDescription>
              الگوی مسیر می‌تواند پارامتر پویا داشته باشد مثل <code dir="ltr">users/:id</code>؛ همین الگو در مسیر مقصد جایگزین می‌شود.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>سرویس</Label>
              <Select dir="rtl" value={rService} onValueChange={setRService}>
                <SelectTrigger><SelectValue placeholder="انتخاب سرویس" /></SelectTrigger>
                <SelectContent>
                  {services.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name} ({s.slug})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-[auto_1fr] gap-2">
              <div className="space-y-2">
                <Label>متد</Label>
                <Select dir="rtl" value={rMethod} onValueChange={setRMethod}>
                  <SelectTrigger className="w-24"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {METHODS.map((m) => (
                      <SelectItem key={m} value={m}>{m}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>مسیر عمومی (بدون نام سرویس)</Label>
                <Input dir="ltr" className="text-left" placeholder="attendance/today" value={rPath} onChange={(e) => setRPath(e.target.value)} />
              </div>
            </div>
            <div className="space-y-2">
              <Label>مسیر مقصد در سرویس بالادست</Label>
              <Input dir="ltr" className="text-left" placeholder="api/v2/attendance/today" value={rTarget} onChange={(e) => setRTarget(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>دسترسی لازم از کلید فراخوان</Label>
              <Select dir="rtl" value={rScope} onValueChange={setRScope}>
                <SelectTrigger><SelectValue placeholder="فقط کلید فعال کافی است" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">فقط کلید فعال کافی است</SelectItem>
                  {scopes.map((sc) => (
                    <SelectItem key={sc.key} value={sc.key}>{sc.label} ({sc.key})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>توضیح</Label>
              <Input value={rDesc} onChange={(e) => setRDesc(e.target.value)} />
            </div>
            <Button className="w-full" onClick={saveRoute} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : "ثبت مسیر"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
