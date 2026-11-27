import type { Graph, GraphNode, KnowledgeBase } from "@chipmunk/sdk";
import ForceGraph from "force-graph";
import { Card, Select, Spin, Switch, Typography, theme } from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import { get } from "../api";
import { ChipmunkEmpty, ErrorAlert, PageHeader } from "../components/common";
import { useLoad } from "../hooks";
import { t } from "../i18n";
import { navigate } from "../router";
import { useDark } from "../theme";

type N = GraphNode & { x?: number; y?: number };
type L = { source: string | N; target: string | N };

const idOf = (v: string | N) => (typeof v === "string" ? v : v.id);

/** The note graph, drawn like Obsidian's: grey dots, thin links, labels as you zoom in, neighbours lit on hover. */
export function GraphPage() {
  const [kb, setKb] = useState("");
  const kbs = useLoad(() => get<{ kbs: KnowledgeBase[] }>("/kbs").then((r) => r.kbs), []);
  const graph = useLoad(() => get<Graph>(`/graph${kb ? `?kb=${kb}` : ""}`), [kb]);
  // Images taken out of imported files would crowd the notes; they are shown on request.
  const [showImages, setShowImages] = useState(() => localStorage.getItem("chipmunk.graph.images") === "1");
  const toggleImages = (v: boolean) => {
    setShowImages(v);
    localStorage.setItem("chipmunk.graph.images", v ? "1" : "0");
  };
  const imageCount = graph.data?.nodes.filter((n) => n.kind === "image").length ?? 0;
  const data = useMemo<Graph | null>(() => {
    const g = graph.data;
    if (!g || showImages) return g;
    const keep = new Set(g.nodes.filter((n) => n.kind !== "image").map((n) => n.id));
    const links = g.links.filter((l) => keep.has(l.source) && keep.has(l.target));
    const degree = new Map<string, number>();
    for (const l of links) for (const id of [l.source, l.target]) degree.set(id, (degree.get(id) ?? 0) + 1);
    return { nodes: g.nodes.filter((n) => keep.has(n.id)).map((n) => ({ ...n, degree: degree.get(n.id) ?? 0 })), links };
  }, [graph.data, showImages]);
  const dark = useDark();
  const { token } = theme.useToken();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el || !data || !data.nodes.length) return;

    const colors = {
      node: token.colorTextSecondary, ghost: token.colorTextQuaternary, line: token.colorBorder, image: token.colorInfo,
      accent: token.colorPrimary, text: token.colorText, muted: token.colorTextTertiary,
    };
    const nodes: N[] = data.nodes.map((n) => ({ ...n }));
    const links: L[] = data.links.map((l) => ({ ...l }));
    const neighbours = new Map<string, Set<string>>();
    for (const l of data.links) {
      if (!neighbours.has(l.source)) neighbours.set(l.source, new Set());
      if (!neighbours.has(l.target)) neighbours.set(l.target, new Set());
      neighbours.get(l.source)!.add(l.target);
      neighbours.get(l.target)!.add(l.source);
    }
    let hover: string | null = null;
    const lit = (id: string) => !hover || id === hover || neighbours.get(hover)?.has(id);
    const radius = (n: N) => 3 + Math.sqrt(n.degree) * 1.8;

    const g = new ForceGraph<N, L>(el)
      .graphData({ nodes, links })
      .backgroundColor("rgba(0,0,0,0)")
      .nodeId("id")
      .nodeLabel(() => "")
      .linkColor((l) => (hover && (idOf(l.source) === hover || idOf(l.target) === hover) ? colors.accent : colors.line))
      .linkWidth((l) => (hover && (idOf(l.source) === hover || idOf(l.target) === hover) ? 1.6 : 1))
      .nodeCanvasObject((n, ctx, scale) => {
        const r = radius(n);
        ctx.globalAlpha = lit(n.id) ? 1 : 0.22;
        ctx.beginPath();
        // Images are small squares, notes are dots.
        if (n.kind === "image") ctx.rect(n.x! - r * 0.8, n.y! - r * 0.8, r * 1.6, r * 1.6);
        else ctx.arc(n.x!, n.y!, r, 0, 2 * Math.PI);
        ctx.fillStyle = n.id === hover ? colors.accent : n.ghost ? colors.ghost : n.kind === "image" ? colors.image : colors.node;
        ctx.fill();
        // Labels fade in with zoom; always on for the hovered node and its neighbours.
        const show = hover ? lit(n.id) : true;
        const alpha = hover ? 1 : Math.min(1, Math.max(0, (scale - 0.45) * 2));
        if (show && alpha > 0.02) {
          ctx.globalAlpha *= alpha;
          ctx.font = `${12 / scale}px ${token.fontFamily}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          ctx.fillStyle = n.ghost ? colors.muted : colors.text;
          ctx.fillText(n.title, n.x!, n.y! + r + 3 / scale);
        }
        ctx.globalAlpha = 1;
      })
      .nodePointerAreaPaint((n, color, ctx) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(n.x!, n.y!, radius(n) + 3, 0, 2 * Math.PI);
        ctx.fill();
      })
      .onNodeHover((n) => {
        hover = n?.id ?? null;
        el.style.cursor = n && !n.ghost ? "pointer" : "";
      })
      .onNodeClick((n) => navigate(n.ghost ? `/note/${encodeURIComponent(n.title)}` : `/doc/${n.id}`))
      .cooldownTicks(200)
      .onEngineStop(() => g.zoomToFit(400, 80));

    // Spread notes out a little more than the defaults, like Obsidian's.
    // distanceMax keeps separate clusters from drifting far apart.
    type Charge = { strength: (n: number) => Charge; distanceMax: (n: number) => Charge };
    (g.d3Force("charge") as unknown as Charge | undefined)?.strength(-140).distanceMax(260);
    (g.d3Force("link") as unknown as { distance: (n: number) => void } | undefined)?.distance(56);

    const fit = () => g.width(el.clientWidth).height(el.clientHeight);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => {
      ro.disconnect();
      g._destructor();
      el.innerHTML = "";
    };
  }, [data, dark, token]);

  const docs = data?.nodes.filter((n) => !n.ghost && n.kind !== "image").length ?? 0;
  const empty = data && data.nodes.length === 0;
  return (
    <>
      <PageHeader title={t("Graph")}
        sub={data && !empty ? t("{docs} notes · {links} links · scroll to zoom, drag to move, click a note to open it", { docs, links: data.links.length }) : t("Notes are dots; [[links]] between them are lines.")}
        extra={<>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Switch size="small" checked={showImages} onChange={toggleImages} />
            <Typography.Text>{t("Show images")}{imageCount ? ` (${imageCount})` : ""}</Typography.Text>
          </label>
          <Select style={{ width: 220 }} value={kb} onChange={setKb}
            options={[{ value: "", label: t("All knowledge bases") }, ...(kbs.data ?? []).map((k) => ({ value: k.id, label: k.name }))]} />
        </>} />
      <ErrorAlert error={graph.error} />
      <Card styles={{ body: { padding: 0, position: "relative", height: "calc(100vh - 210px)", minHeight: 420, overflow: "hidden" } }}>
        {!graph.ready && <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}><Spin /></div>}
        {empty && (
          <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>
            <ChipmunkEmpty title={t("The graph is empty")}>{t("Notes appear here as dots; [[links]] between them become lines.")}</ChipmunkEmpty>
          </div>
        )}
        <div ref={box} style={{ position: "absolute", inset: 0 }} />
        {data?.nodes.some((n) => n.ghost) && (
          <Typography.Text type="secondary" style={{ position: "absolute", left: 16, bottom: 12, fontSize: 12 }}>
            {t("Grey dots are notes not written yet")}
          </Typography.Text>
        )}
      </Card>
    </>
  );
}
