import type { Graph, GraphNode, KnowledgeBase } from "@chipmunk/sdk";
import ForceGraph from "force-graph";
import { useEffect, useRef, useState } from "react";
import { get } from "../api";
import { Empty, ErrorBox } from "../components/ui";
import { useLoad } from "../hooks";
import { t } from "../i18n";
import { usePrefs } from "../prefs";
import { navigate } from "../router";
import { Hop } from "../components/Hop";

type N = GraphNode & { x?: number; y?: number };
type L = { source: string | N; target: string | N };

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const idOf = (v: string | N) => (typeof v === "string" ? v : v.id);

/** The note graph, drawn like Obsidian's: grey dots, thin links, labels as you zoom in, neighbours lit on hover. */
export function GraphPage() {
  const [kb, setKb] = useState("");
  const kbs = useLoad(() => get<{ kbs: KnowledgeBase[] }>("/kbs").then((r) => r.kbs), []);
  const graph = useLoad(() => get<Graph>(`/graph${kb ? `?kb=${kb}` : ""}`), [kb]);
  const prefs = usePrefs();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current, data = graph.data;
    if (!el || !data || !data.nodes.length) return;

    const colors = { node: css("--fg-2"), ghost: css("--faint"), line: css("--line"), accent: css("--accent"), text: css("--fg"), muted: css("--muted") };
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
        ctx.arc(n.x!, n.y!, r, 0, 2 * Math.PI);
        ctx.fillStyle = n.id === hover ? colors.accent : n.ghost ? colors.ghost : colors.node;
        ctx.fill();
        // Labels fade in with zoom; always on for the hovered node and its neighbours.
        const show = hover ? lit(n.id) : true;
        const alpha = hover ? 1 : Math.min(1, Math.max(0, (scale - 0.45) * 2));
        if (show && alpha > 0.02) {
          ctx.globalAlpha *= alpha;
          ctx.font = `${12 / scale}px ${css("--font") || "sans-serif"}`;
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
  }, [graph.data, prefs.theme]);

  const docs = graph.data?.nodes.filter((n) => !n.ghost).length ?? 0;
  return (
    <div className="graphwrap">
      <div className="graphbar">
        <select className="select" value={kb} onChange={(e) => setKb(e.target.value)}>
          <option value="">{t("All knowledge bases")}</option>
          {kbs.data?.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
        </select>
      </div>
      <ErrorBox error={graph.error} />
      {!graph.ready && <div className="page" style={{ paddingTop: 80 }}><Hop ready={false}>{null}</Hop></div>}
      {graph.data && graph.data.nodes.length === 0 && (
        <div className="page" style={{ paddingTop: 80 }}>
          <div className="card"><Empty title={t("The graph is empty")}>{t("Notes appear here as dots; [[links]] between them become lines.")}</Empty></div>
        </div>
      )}
      <div ref={box} style={{ position: "absolute", inset: 0 }} />
      {graph.data && graph.data.nodes.length > 0 && (
        <div className="graphstat">{t("{docs} notes · {links} links · scroll to zoom, drag to move, click a note to open it", { docs, links: graph.data.links.length })}</div>
      )}
    </div>
  );
}
