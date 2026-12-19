import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActionIcon, Alert, Badge, Button, Divider, Group, Kbd, Loader, Modal, Paper, Progress, RangeSlider,
  ScrollArea, SegmentedControl, Slider, Stack, Switch, Text, Tooltip, useMantineColorScheme,
} from "@mantine/core";
import {
  IconArrowBackUp, IconBox, IconChevronLeft, IconChevronRight, IconDeviceFloppy, IconFileImport, IconHelp,
  IconMoon, IconPencilCheck, IconPlayerPlay, IconPlayerStop, IconPlus, IconPointer, IconScan, IconSun, IconTrash, IconX,
} from "@tabler/icons-react";

import { api } from "./api";
import { LANGS, useI18n } from "./i18n";
import { PART_COLORS, emptyPart, flagFrames, flaggedSegments, hasPart, hasPrompt, promptFrames } from "./parts";
import FrameCanvas from "./components/FrameCanvas";
import CoverageChart from "./components/CoverageChart";
import HelpModal from "./components/HelpModal";

const pct = (c) => (c == null ? "—" : `${Math.round(c * 100)}%`);
const stem = (f) => f.replace(/\.[a-z]+$/i, "");
const ADVANCED_KEY = "masker.advanced";

// Coverage stats of a track run (mask_server coverage_stats) as text.
function covText(t, c) {
  if (!c) return t("cov.none");
  const s = t("cov.summary", { min: c.min, median: c.median, max: c.max, lostPct: c.lost_pct, lost: c.lost });
  return c.lost ? `${s} (${stem(c.lost_from)}..${stem(c.lost_to)})` : s;
}

function loadAdvanced() {
  try { return localStorage.getItem(ADVANCED_KEY) === "1"; } catch (e) { return false; }
}

export default function App() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const { t, lang, setLang } = useI18n();
  const dark = colorScheme !== "light";

  // Simple mode (default): points, preview, track, save. Advanced adds parts, box, YOLO, range and mode.
  const [advanced, setAdvancedState] = useState(loadAdvanced);
  const [help, setHelp] = useState(false);
  const [info, setInfo] = useState(null);
  const [fatal, setFatal] = useState(null);
  const [cur, setCur] = useState(0);
  const [parts, setParts] = useState([emptyPart()]);
  const [active, setActive] = useState(0);
  const [history, setHistory] = useState([]);
  const [toolSel, setTool] = useState("points");
  const [preview, setPreview] = useState(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [autoPreview, setAutoPreview] = useState(true);
  const [cov, setCov] = useState([]);
  const [lost, setLost] = useState(0.08);
  const [mask, setMask] = useState(null);
  const [maskVer, setMaskVer] = useState(0);
  const [job, setJob] = useState(null);
  const [range, setRange] = useState([0, 0]);
  const [modeSel, setMode] = useState("replace");
  const [showMask, setShowMask] = useState(true);
  const [showPreview, setShowPreview] = useState(true);
  const [dim, setDim] = useState(true);
  const [boxes, setBoxes] = useState(null);
  const [msg, setMsg] = useState(null);
  const [confirm, setConfirm] = useState(null);

  const tool = advanced ? toolSel : "points";
  const mode = advanced ? modeSel : "replace";
  const live = advanced ? autoPreview : true;

  const n = info ? info.frames.length : 0;
  const flags = useMemo(() => flagFrames(cov, lost), [cov, lost]);
  const segments = useMemo(() => flaggedSegments(flags), [flags]);
  const drafted = cov.filter((c) => c != null).length;
  // All parts of the prompt sit on one frame (the first click sets it).
  const frames = promptFrames(parts);
  const promptFrame = frames.length ? frames[0] : null;
  const curParts = parts.filter((p) => hasPart(p) && p.frame === cur);
  const plus = parts.reduce((s, p) => s + p.points.filter((q) => q[2]).length, 0);
  const minus = parts.reduce((s, p) => s + p.points.filter((q) => !q[2]).length, 0);

  function setAdvanced(v) {
    setAdvancedState(v);
    if (!v) setActive(0);
    try { localStorage.setItem(ADVANCED_KEY, v ? "1" : "0"); } catch (e) { /* no storage */ }
  }

  // ---------------------------------------------------------------- data
  const refreshCoverage = useCallback(() =>
    api.coverage().then((r) => { setCov(r.coverage); setLost(r.lost_cover); }).catch((e) => setMsg({ c: "red", t: e.message })), []);

  const refreshInfo = useCallback(() => api.info().then((r) => { setInfo(r); return r; }), []);

  useEffect(() => {
    refreshInfo()
      .then((r) => {
        setRange([0, r.frames.length - 1]);
        if (r.job.running) setJob(r.job);
        return refreshCoverage();
      })
      .catch((e) => setFatal(e.message));
  }, []);

  useEffect(() => {
    if (!info) return;
    let alive = true;
    api.mask(cur, maskVer).then((b) => alive && setMask(b)).catch(() => alive && setMask(null));
    return () => { alive = false; };
  }, [cur, maskVer, info]);

  // Poll the running track; refresh the chart and the shown mask as frames come in.
  const lastVer = useRef(-1);
  useEffect(() => {
    if (!job || !job.running) return;
    const timer = setInterval(async () => {
      try {
        const j = await api.job();
        setJob(j);
        if (j.version !== lastVer.current) {
          lastVer.current = j.version;
          refreshCoverage();
          setMaskVer((v) => v + 1);
        }
        if (!j.running) {
          refreshInfo();
          if (j.error) setMsg({ c: "red", t: t("msg.trackFailed", { error: j.error }) });
          else if (j.result) {
            const r = j.result;
            const p = { count: r.done, s: r.time_s, cov: covText(t, r.cov) };
            setMsg({ c: r.stopped ? "yellow" : "teal",
                     t: r.stopped ? t("msg.trackStopped", p) : t("msg.trackDone", p) });
          }
        }
      } catch (e) { setMsg({ c: "red", t: e.message }); }
    }, 700);
    return () => clearInterval(timer);
  }, [job && job.running, t]);

  // Live preview of the prompt on its frame (SAM 2 on this frame only).
  useEffect(() => {
    if (!live || !info || !curParts.length || (job && job.running)) return;
    const timer = setTimeout(() => runPreview(), 250);
    return () => clearTimeout(timer);
  }, [parts, cur, live, info]);

  useEffect(() => { if (preview && !parts.some((p) => hasPart(p) && p.frame === preview.frame)) setPreview(null); }, [parts]);

  async function runPreview() {
    if (!curParts.length) return;
    const i = cur;
    setPreviewBusy(true);
    try { setPreview({ frame: i, mask: await api.preview(i, curParts) }); setShowPreview(true); }
    catch (e) { setMsg({ c: "red", t: t("msg.previewError", { error: e.message }) }); }
    setPreviewBusy(false);
  }

  // ---------------------------------------------------------------- prompt editing
  const snapshot = () => setHistory((h) => [...h.slice(-60), { parts, active }]);

  // A click adds to the active part. If the prompt is on another frame, it moves here
  // (a fresh prompt on this frame; Ctrl+Z brings the old one back).
  function editPart(fn) {
    snapshot();
    let ps = parts;
    let k = active;
    if (promptFrame !== null && promptFrame !== cur) {
      ps = [emptyPart()];
      k = 0;
      setPreview(null);
      setBoxes(null);
      setMsg({ c: "blue", t: t("msg.promptMoved", { frame: stem(info.frames[cur]) }) });
    }
    setActive(k);
    setParts(ps.map((p, i) => (i === k ? { ...fn(p), frame: cur } : p)));
  }

  const addPoint = (pt) => editPart((p) => ({ ...p, points: [...p.points, pt] }));
  const setBox = (box) => editPart((p) => ({ ...p, box }));

  function undo() {
    setHistory((h) => {
      if (!h.length) return h;
      const s = h[h.length - 1];
      setParts(s.parts);
      setActive(Math.min(s.active, s.parts.length - 1));
      return h.slice(0, -1);
    });
  }

  function clearPrompt() {
    snapshot();
    setParts([emptyPart()]);
    setActive(0);
    setPreview(null);
    setBoxes(null);
  }

  function addPart() {
    snapshot();
    setParts((ps) => [...ps, emptyPart()]);
    setActive(parts.length);
  }

  function removePart(k) {
    snapshot();
    const ps = parts.filter((_, i) => i !== k);
    setParts(ps.length ? ps : [emptyPart()]);
    setActive((a) => Math.max(0, Math.min(a > k ? a - 1 : a, ps.length - 1)));
  }

  async function suggestBoxes() {
    setMsg(null);
    try {
      const r = await api.yolo(cur);
      setBoxes(r.boxes);
      if (!r.boxes.length) setMsg({ c: "yellow", t: t("msg.yoloNothing") });
    } catch (e) { setMsg({ c: "red", t: t("msg.yoloError", { error: e.message }) }); }
  }

  // ---------------------------------------------------------------- write / track / save
  async function applyHere() {
    setMsg(null);
    try {
      await api.apply(cur, curParts, mode);
      setMsg({ c: "teal", t: t("msg.applied", { frame: stem(info.frames[cur]) }) });
      await refreshCoverage(); setMaskVer((v) => v + 1); await refreshInfo();
    } catch (e) { setMsg({ c: "red", t: e.message }); }
  }

  async function track() {
    setMsg(null);
    try {
      const j = await api.track({ start: range[0], end: range[1], parts: parts.filter(hasPart), mode });
      lastVer.current = -1;
      setJob(j);
    } catch (e) { setMsg({ c: "red", t: e.message }); }
  }

  const ask = (title, text, action, color = "blue") => setConfirm({ title, text, action, color });

  async function doConfirm() {
    const c = confirm;
    setConfirm(null);
    try { await c.action(); } catch (e) { setMsg({ c: "red", t: e.message }); }
  }

  const doImport = async () => {
    const r = await api.importMasks();
    setMsg({ c: "teal", t: t("msg.imported", { count: r.imported }) });
    await refreshCoverage(); await refreshInfo(); setMaskVer((v) => v + 1);
  };
  const doReset = async () => {
    await api.reset();
    setMsg({ c: "teal", t: t("msg.cleared") });
    await refreshCoverage(); await refreshInfo(); setMaskVer((v) => v + 1);
  };
  const doSave = async () => {
    const r = await api.save();
    setMsg({ c: "teal", t: [t("msg.savedMasks", { count: r.saved, out: r.out }),
      r.missing ? t("msg.savedMissing", { count: r.missing }) : "",
      r.backup ? t("msg.savedBackup", { backup: r.backup }) : "",
      "OpenMVS: -MaskPath workspace\\masks"].filter(Boolean).join(" ") });
    await refreshInfo();
  };

  // ---------------------------------------------------------------- keys
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") { e.preventDefault(); undo(); return; }
      if (e.code === "ArrowRight" || e.code === "KeyD") setCur((c) => Math.min(n - 1, c + (e.shiftKey ? 10 : 1)));
      else if (e.code === "ArrowLeft" || e.code === "KeyA") setCur((c) => Math.max(0, c - (e.shiftKey ? 10 : 1)));
      else if (e.code === "KeyP") setTool("points");
      else if (e.code === "KeyB") setTool("box");
      else if (e.code === "KeyM") setShowMask((v) => !v);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [n, parts, active, history]);

  // ---------------------------------------------------------------- render
  if (fatal) return <Alert color="red" m="xl" title={t("app.title")}>{t("app.serverDown", { error: fatal })}</Alert>;
  if (!info) return <Group m="xl"><Loader size="sm" /><Text>{t("app.connecting")}</Text></Group>;

  const running = job && job.running;
  const bg = dark ? "#1a1a1a" : "#f8f9fa";
  const border = dark ? "1px solid #333" : "1px solid #dee2e6";
  const name = (i) => stem(info.frames[i]);
  const allRange = range[0] === 0 && range[1] === n - 1;
  const canApply = curParts.length > 0 && !running;

  return (
    <div style={{ height: "100vh", display: "flex", flexDirection: "column" }}>
      {/* ------------------------------------------------ top bar */}
      <Group px="md" py={8} gap="xs" style={{ background: bg, borderBottom: border }}>
        <img src="/logo.png" width={28} height={28} style={{ objectFit: "contain", marginRight: 8 }} />
        <Text fw={600}>{t("app.title")}</Text>
        <Text size="sm" c="dimmed">{t("top.stats", { count: n, w: info.width, h: info.height, drafted })}</Text>
        <div style={{ flex: 1 }} />
        {info.out_masks > 0 && (
          <Button size="xs" variant="subtle" leftSection={<IconFileImport size={14} />} disabled={running}
                  onClick={() => ask(t("top.importTitle"), t("top.importText", { count: info.out_masks, out: info.out }), doImport)}>
            {t("top.import", { count: info.out_masks })}
          </Button>
        )}
        <Button size="xs" variant="subtle" color="red" leftSection={<IconTrash size={14} />} disabled={running || !drafted}
                onClick={() => ask(t("top.clearDraft"), t("top.clearDraftText"), doReset, "red")}>
          {t("top.clearDraft")}
        </Button>
        <Tooltip label={t("step.save")}>
          <Button size="xs" leftSection={<IconDeviceFloppy size={14} />} disabled={running || !drafted}
                  onClick={() => ask(t("top.saveTitle"), [
                    t("top.saveText", { count: drafted, out: info.out }),
                    n - drafted ? t("top.saveMissing", { count: n - drafted }) : "",
                    info.out_masks ? t("top.saveBackup", { count: info.out_masks }) : "",
                    t("top.saveLost", { pct: Math.round(lost * 100), count: flags.filter((f) => f === "lost").length }),
                  ].filter(Boolean).join(" "), doSave)}>
            {t("top.save")}
          </Button>
        </Tooltip>
        <Divider orientation="vertical" mx={4} />
        <Switch size="sm" label={t("top.advanced")} checked={advanced} onChange={(e) => setAdvanced(e.currentTarget.checked)} />
        <Button size="xs" variant="default" leftSection={<IconHelp size={14} />} onClick={() => setHelp(true)}>
          {t("top.help")}
        </Button>
        <Tooltip label={t("top.language")}>
          <SegmentedControl size="xs" value={lang} onChange={setLang}
                            data={LANGS.map((l) => ({ value: l, label: l.toUpperCase() }))} />
        </Tooltip>
        <Tooltip label={dark ? t("top.themeLight") : t("top.themeDark")}>
          <ActionIcon variant="default" size="lg" onClick={() => setColorScheme(dark ? "light" : "dark")}>
            {dark ? <IconSun size={18} /> : <IconMoon size={18} />}
          </ActionIcon>
        </Tooltip>
      </Group>

      <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
        {/* ------------------------------------------------ prompt panel */}
        <Paper w={280} p="sm" radius={0} style={{ borderRight: border, overflow: "auto" }}>
          <Stack gap="xs">
            <Text fw={600} size="sm">{t("step.prompt")}</Text>
            {advanced && (
              <SegmentedControl size="xs" value={tool} onChange={setTool} data={[
                { value: "points", label: <Group gap={4} wrap="nowrap"><IconPointer size={14} />{t("prompt.points")} <Kbd size="xs">P</Kbd></Group> },
                { value: "box", label: <Group gap={4} wrap="nowrap"><IconBox size={14} />{t("prompt.box")} <Kbd size="xs">B</Kbd></Group> },
              ]} />
            )}
            <Text size="sm">{tool === "points" ? t("prompt.hintPoints") : t("prompt.hintBox")}</Text>
            <Group gap={6}>
              <Badge color="green" variant="light">+{plus}</Badge>
              <Badge color="red" variant="light">−{minus}</Badge>
              {previewBusy && <Loader size="xs" />}
            </Group>
            {promptFrame !== null && promptFrame !== cur && (
              <Alert p={6} color="blue" fz="xs">
                {t("prompt.onFrame", { frame: name(promptFrame) })}{" "}
                <Button size="compact-xs" variant="subtle" onClick={() => setCur(promptFrame)}>{t("prompt.goThere")}</Button>
              </Alert>
            )}
            <Group gap={6} grow>
              <Button size="xs" variant="default" leftSection={<IconArrowBackUp size={14} />} disabled={!history.length} onClick={undo}>
                {t("prompt.undo")}
              </Button>
              <Button size="xs" variant="default" color="red" leftSection={<IconX size={14} />} disabled={!hasPrompt(parts)} onClick={clearPrompt}>
                {t("prompt.clear")}
              </Button>
            </Group>
            <Tooltip label={t("prompt.applyHint")} multiline w={260}>
              <Button size="xs" variant="light" color="teal" leftSection={<IconPencilCheck size={14} />} disabled={!canApply} onClick={applyHere}>
                {t("prompt.apply")}
              </Button>
            </Tooltip>
            {!advanced && parts.filter(hasPart).length > 1 && (
              <Text size="xs" c="dimmed">{t("prompt.partsHidden", { count: parts.filter(hasPart).length })}</Text>
            )}

            {advanced && (
              <>
                <Divider label={t("prompt.parts")} labelPosition="left" />
                {parts.map((p, k) => (
                  <Paper key={k} withBorder p={6} onClick={() => setActive(k)}
                         style={{ cursor: "pointer", borderColor: k === active ? PART_COLORS[k % PART_COLORS.length] : undefined,
                                  borderWidth: k === active ? 2 : 1 }}>
                    <Group gap={6} wrap="nowrap">
                      <div style={{ width: 12, height: 12, borderRadius: 6, background: PART_COLORS[k % PART_COLORS.length] }} />
                      <Text size="sm" style={{ flex: 1 }}>{t("prompt.part", { k: k + 1 })}</Text>
                      <Badge size="xs" color="green" variant="light">+{p.points.filter((q) => q[2]).length}</Badge>
                      <Badge size="xs" color="red" variant="light">−{p.points.filter((q) => !q[2]).length}</Badge>
                      {p.box && <Badge size="xs" variant="light">{t("prompt.boxBadge")}</Badge>}
                      <ActionIcon size="sm" variant="subtle" color="gray" onClick={(e) => { e.stopPropagation(); removePart(k); }}>
                        <IconX size={12} />
                      </ActionIcon>
                    </Group>
                  </Paper>
                ))}
                <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={addPart}>{t("prompt.addPart")}</Button>

                <Divider label={t("prompt.suggest")} labelPosition="left" />
                <Button size="xs" variant="light" leftSection={<IconScan size={14} />} disabled={running} onClick={suggestBoxes}>
                  {t("prompt.yolo")}
                </Button>
                {boxes && boxes.slice(0, 6).map((b, k) => (
                  <Button key={k} size="compact-xs" variant="subtle" justify="space-between"
                          onClick={() => { setBox(b.box); setBoxes(null); }}>
                    {t("prompt.yoloBox", { cls: b.cls, conf: Math.round(b.conf * 100), area: Math.round(b.area * 100) })}
                  </Button>
                ))}

                <Divider label={t("prompt.preview")} labelPosition="left" />
                <Switch size="xs" label={t("prompt.livePreview")} checked={autoPreview} onChange={(e) => setAutoPreview(e.currentTarget.checked)} />
                <Button size="xs" variant="default" loading={previewBusy} disabled={!curParts.length || running} onClick={runPreview}>
                  {t("prompt.previewNow")}
                </Button>
              </>
            )}
          </Stack>
        </Paper>

        {/* ------------------------------------------------ frame */}
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", background: dark ? "#111" : "#e9ecef" }}>
          <Group px="sm" py={4} gap="md">
            <Text size="sm" fw={600}>{name(cur)}</Text>
            <Text size="xs" c="dimmed">{t("frame.info", { i: cur + 1, n, pct: pct(cov[cur]) })}</Text>
            {flags[cur] && <Badge size="xs" color={flags[cur] === "lost" ? "red" : "orange"}>{flags[cur] === "lost" ? t("frame.lost") : t("frame.drop")}</Badge>}
            <div style={{ flex: 1 }} />
            <Switch size="xs" label={<>{t("frame.mask")} <Kbd size="xs">M</Kbd></>} checked={showMask} onChange={(e) => setShowMask(e.currentTarget.checked)} />
            {advanced && <Switch size="xs" label={t("frame.dim")} checked={dim} onChange={(e) => setDim(e.currentTarget.checked)} />}
            {advanced && <Switch size="xs" label={t("frame.preview")} checked={showPreview} onChange={(e) => setShowPreview(e.currentTarget.checked)} />}
          </Group>
          <FrameCanvas src={api.frameUrl(cur)} width={info.width} height={info.height}
                       mask={mask} preview={preview && preview.frame === cur ? preview.mask : null}
                       showMask={showMask} showPreview={advanced ? showPreview : true} dim={advanced ? dim : true}
                       parts={parts.map((p) => (p.frame === cur ? p : emptyPart()))} activePart={active} showPrompt tool={tool}
                       onPoint={addPoint} onBox={setBox} />
          {msg && (
            <Alert color={msg.c} p={8} m={6} withCloseButton onClose={() => setMsg(null)} fz="sm">{msg.t}</Alert>
          )}
        </div>

        {/* ------------------------------------------------ track panel */}
        <Paper w={300} p="sm" radius={0} style={{ borderLeft: border, display: "flex", flexDirection: "column", minHeight: 0 }}>
          <Stack gap="xs">
            <Text fw={600} size="sm">{t("step.track")}</Text>
            <Group gap={6} wrap="nowrap">
              <Text size="xs" style={{ flex: 1 }}>
                {allRange ? t("track.allFrames", { count: n })
                  : t("track.range", { from: name(range[0]), to: name(range[1]), count: range[1] - range[0] + 1 })}
              </Text>
              {!allRange && !advanced && (
                <Button size="compact-xs" variant="default" onClick={() => setRange([0, n - 1])}>{t("track.all")}</Button>
              )}
            </Group>
            {advanced && (
              <>
                <RangeSlider min={0} max={n - 1} value={range} onChange={setRange} minRange={0} label={(v) => v + 1} />
                <Group gap={6}>
                  <Button size="compact-xs" variant="default" onClick={() => setRange([0, n - 1])}>{t("track.all")}</Button>
                  <Button size="compact-xs" variant="default" onClick={() => setRange([cur, n - 1])}>{t("track.fromHere")}</Button>
                  <Button size="compact-xs" variant="default" onClick={() => setRange([0, cur])}>{t("track.upToHere")}</Button>
                </Group>
                <SegmentedControl size="xs" value={mode} onChange={setMode} data={[
                  { value: "replace", label: t("track.replace") },
                  { value: "union", label: t("track.union") },
                ]} />
              </>
            )}
            {promptFrame !== null && (promptFrame < range[0] || promptFrame > range[1]) && (
              <Alert p={6} color="yellow" fz="xs">{t("track.outside")}</Alert>
            )}
            {running ? (
              <>
                <Text size="xs">{job.stage === "tracking"
                  ? t("track.tracking", { from: stem(job.phase_args.from), to: stem(job.phase_args.to),
                      prompt: stem(job.phase_args.prompt) + (job.phase_args.groups > 1 ? ` (${job.phase_args.group}/${job.phase_args.groups})` : "") })
                  : job.stage === "loading" ? t("track.loading") : t("track.starting")}</Text>
                <Progress value={job.total ? (100 * job.done) / job.total : 5} animated />
                <Text size="xs" c="dimmed">{t("track.progress", { done: job.done, total: job.total || "?" })}</Text>
                <Button size="xs" color="red" variant="light" leftSection={<IconPlayerStop size={14} />} disabled={job.stopping}
                        onClick={() => api.stop().then(setJob)}>
                  {job.stopping ? t("track.stopping") : t("track.stop")}
                </Button>
              </>
            ) : (
              <Button leftSection={<IconPlayerPlay size={16} />} disabled={!hasPrompt(parts)} onClick={track}>
                {t("track.run", { count: range[1] - range[0] + 1 })}
              </Button>
            )}
            {!hasPrompt(parts) && !running && <Text size="xs" c="dimmed">{t("track.needPrompt")}</Text>}

            <Divider mt="xs" />
            <Text fw={600} size="sm">{t("step.check")}</Text>
          </Stack>
          <ScrollArea style={{ flex: 1 }} mt={4}>
            <Stack gap={4}>
              {!drafted && <Text size="xs" c="dimmed">{t("track.noMasks")}</Text>}
              {drafted > 0 && !segments.length && <Text size="xs" c="teal">{t("track.noProblems")}</Text>}
              {segments.length > 0 && <Text size="xs" c="dimmed">{t("track.problemsHint", { count: segments.length })}</Text>}
              {segments.map((s, k) => (
                <Button key={k} size="compact-xs" variant="light" color={s.kind === "lost" ? "red" : "orange"} justify="space-between"
                        onClick={() => { setCur(s.start); setRange([Math.max(0, s.start - 2), Math.min(n - 1, s.end + 2)]); }}>
                  {name(s.start)}{s.end > s.start ? `…${name(s.end)}` : ""} · {s.kind === "lost" ? t("track.segLost") : t("track.segDrop")} ({s.end - s.start + 1})
                </Button>
              ))}
              {advanced && info.runs.length > 0 && <Divider label={t("track.runs", { count: info.runs.length })} labelPosition="left" mt="xs" />}
              {advanced && info.runs.slice().reverse().map((r, k) => (
                <Text key={k} size="xs" c={r.error ? "red" : "dimmed"}>
                  {t("track.runLine", { from: stem(r.range[0]), to: stem(r.range[1]), prompt: (r.prompt_frames || [r.prompt_frame]).map(stem).join(", "), count: r.parts.length,
                                        mode: r.mode === "union" ? t("track.modeUnion") : t("track.modeReplace") })}
                  {r.cov !== undefined ? ` · ${covText(t, r.cov)}` : r.coverage ? ` · ${r.coverage}` : ""}{r.error ? ` · ${r.error}` : ""}
                </Text>
              ))}
            </Stack>
          </ScrollArea>
        </Paper>
      </div>

      {/* ------------------------------------------------ timeline */}
      <div style={{ background: bg, borderTop: border, padding: "6px 12px" }}>
        <CoverageChart coverage={cov.length ? cov : new Array(n).fill(null)} flags={flags} current={cur} range={range} onPick={setCur} />
        <Group gap="xs" mt={4} wrap="nowrap">
          <ActionIcon variant="default" onClick={() => setCur((c) => Math.max(0, c - 1))}><IconChevronLeft size={16} /></ActionIcon>
          <Slider style={{ flex: 1 }} min={0} max={n - 1} value={cur} onChange={setCur} label={(v) => name(v)} size="sm" />
          <ActionIcon variant="default" onClick={() => setCur((c) => Math.min(n - 1, c + 1))}><IconChevronRight size={16} /></ActionIcon>
        </Group>
        <Group gap={4} mt={6} wrap="nowrap" style={{ overflow: "hidden" }} justify="center">
          {Array.from({ length: 13 }, (_, k) => cur - 6 + k).filter((i) => i >= 0 && i < n).map((i) => (
            <img key={i} src={api.frameUrl(i, 160)} onClick={() => setCur(i)} title={`${name(i)} · ${pct(cov[i])}`}
                 style={{ width: 96, height: 96 * info.height / info.width, objectFit: "cover", cursor: "pointer", borderRadius: 3,
                          outline: i === cur ? "2px solid #fcc419" : flags[i] === "lost" ? "2px solid #fa5252"
                            : flags[i] === "drop" ? "2px solid #ff922b" : "none",
                          opacity: i === cur ? 1 : 0.8 }} />
          ))}
        </Group>
      </div>

      <Modal opened={!!confirm} onClose={() => setConfirm(null)} title={confirm && confirm.title} size="md">
        <Text size="sm">{confirm && confirm.text}</Text>
        <Group justify="flex-end" mt="md">
          <Button variant="default" onClick={() => setConfirm(null)}>{t("common.cancel")}</Button>
          <Button color={confirm && confirm.color} onClick={doConfirm}>{t("common.ok")}</Button>
        </Group>
      </Modal>
      <HelpModal opened={help} onClose={() => setHelp(false)} title={t("top.help")} />
    </div>
  );
}
