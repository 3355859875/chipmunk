import { Anchor, Card, Col, Collapse, Descriptions, Flex, Input, Row, Table, Tag, Typography } from "antd";
import { type ReactNode, useMemo, useState } from "react";
import { get } from "../api";
import { ErrorAlert, Loading, PageHeader } from "../components/common";
import { useLoad } from "../hooks";
import { t } from "../i18n";

// A read-only view of /api/openapi.json, drawn with the app's own components:
// no third-party viewer, nothing loaded from the internet.

type Schema = {
  $ref?: string; type?: string | string[]; properties?: Record<string, Schema>; required?: string[]; items?: Schema;
  enum?: unknown[]; const?: unknown; allOf?: Schema[]; anyOf?: Schema[]; oneOf?: Schema[]; description?: string;
  format?: string; additionalProperties?: Schema | boolean; minLength?: number; maxLength?: number; minimum?: number;
  maximum?: number; pattern?: string; default?: unknown; example?: unknown;
};
type Param = { name: string; in: string; required?: boolean; description?: string; schema?: Schema };
type Media = Record<string, { schema?: Schema }>;
type Operation = {
  summary?: string; description?: string; tags?: string[]; security?: Record<string, string[]>[]; parameters?: Param[];
  requestBody?: { required?: boolean; content?: Media }; responses?: Record<string, { description?: string; content?: Media }>;
};
type Doc = {
  info: { title: string; version: string; description?: string };
  tags?: { name: string; description?: string }[];
  paths: Record<string, Record<string, Operation>>;
  components?: { schemas?: Record<string, Schema> };
};

const METHOD_COLOR: Record<string, string> = { get: "blue", post: "green", put: "orange", patch: "gold", delete: "red" };
const refName = (ref: string) => ref.split("/").pop()!;
const anchorOf = (name: string) => `schema-${name}`;

/** A schema as a short TypeScript-like type. */
function typeText(s: Schema | undefined, depth = 0): ReactNode {
  if (!s) return "unknown";
  if (s.$ref) return <a href={`#${anchorOf(refName(s.$ref))}`}>{refName(s.$ref)}</a>;
  if (s.allOf) {
    // zod-openapi writes "Ref plus a description or nullability" as allOf.
    const nullable = s.allOf.some((x) => Array.isArray(x.type) && x.type.includes("null"));
    return <>{join(s.allOf.filter((x) => x.$ref || x.properties).map((x) => typeText(x, depth)), " & ")}{nullable && " | null"}</>;
  }
  if (s.anyOf || s.oneOf) return join((s.anyOf ?? s.oneOf)!.map((x) => typeText(x, depth)), " | ");
  if (s.const !== undefined) return JSON.stringify(s.const);
  if (s.enum) return s.enum.map((v) => JSON.stringify(v)).join(" | ");
  const types = Array.isArray(s.type) ? s.type : s.type ? [s.type] : [];
  const nullable = types.includes("null");
  const base = types.find((x) => x !== "null");
  let out: ReactNode;
  if (base === "array") out = <>{typeText(s.items, depth)}[]</>;
  else if (base === "object" || s.properties) {
    out = s.properties ? <ObjectType s={s} depth={depth} /> : "object";
  } else if (base === "integer") out = "integer";
  else if (base === "string" && s.format === "binary") out = "file";
  else out = base ?? "unknown";
  return nullable ? <>{out} | null</> : out;
}

function join(parts: ReactNode[], sep: string) {
  return parts.map((p, i) => <span key={i}>{i > 0 && sep}{p}</span>);
}

function constraints(s: Schema): string {
  const c: string[] = [];
  if (s.minLength !== undefined || s.maxLength !== undefined) c.push(`${s.minLength ?? 0}–${s.maxLength ?? "∞"} chars`);
  if (s.minimum !== undefined || s.maximum !== undefined) c.push(`${s.minimum ?? "−∞"}–${s.maximum ?? "∞"}`);
  if (s.pattern) c.push(`/${s.pattern}/`);
  if (s.default !== undefined) c.push(`default ${JSON.stringify(s.default)}`);
  if (s.format && s.format !== "binary") c.push(s.format);
  return c.join(" · ");
}

/** Description of a property, which may sit on an allOf wrapper. */
const describe = (s: Schema) => s.description ?? s.allOf?.find((x) => x.description)?.description;

function ObjectType({ s, depth }: { s: Schema; depth: number }) {
  const pad = "  ".repeat(depth + 1);
  return (
    <>
      {"{"}
      {Object.entries(s.properties ?? {}).map(([k, v]) => {
        const note = [describe(v), constraints(v)].filter(Boolean).join(" · ");
        return (
          <div key={k}>
            {pad}<b>{k}</b>{s.required?.includes(k) ? "" : "?"}: {typeText(v, depth + 1)}
            {note && <Typography.Text type="secondary">{"  // "}{note}</Typography.Text>}
          </div>
        );
      })}
      {"  ".repeat(depth)}{"}"}
    </>
  );
}

const Code = ({ children }: { children: ReactNode }) => (
  <pre className="api-schema" style={{ margin: 0, padding: "8px 12px", fontSize: 12.5, lineHeight: 1.6, overflowX: "auto", whiteSpace: "pre", background: "var(--ant-color-fill-quaternary, rgba(0,0,0,.03))", borderRadius: 6 }}>
    {children}
  </pre>
);

function securityText(sec: Operation["security"]) {
  if (!sec || sec.length === 0) return t("None");
  return sec.map((s) => Object.keys(s).map((k) => (k === "session" ? t("Web session") : k === "apiKey" ? t("API key") : k)).join(" + ")).join(t(" or "));
}

function OperationView({ op }: { op: Operation }) {
  const params = op.parameters ?? [];
  const body = op.requestBody?.content;
  return (
    <Flex vertical gap={14}>
      {op.description && <Typography.Text>{op.description}</Typography.Text>}
      <Descriptions size="small" column={1} items={[{ key: "auth", label: t("Who may call"), children: securityText(op.security) }]} />
      {params.length > 0 && (
        <Table<Param> size="small" rowKey={(p) => `${p.in}:${p.name}`} pagination={false} dataSource={params}
          columns={[
            { title: t("Parameter"), dataIndex: "name", width: 160, render: (v, p) => <><Typography.Text code>{v}</Typography.Text>{p.required ? "" : "?"}</> },
            { title: t("In"), dataIndex: "in", width: 80 },
            { title: t("Type"), key: "type", width: 120, render: (_, p) => typeText(p.schema) },
            { title: t("Description"), key: "d", render: (_, p) => [p.description ?? p.schema?.description, p.schema && constraints(p.schema)].filter(Boolean).join(" · ") },
          ]} />
      )}
      {body && Object.entries(body).map(([type, m]) => (
        <div key={type}>
          <Typography.Text strong>{t("Request body")}</Typography.Text> <Typography.Text type="secondary">{type}</Typography.Text>
          <Code>{typeText(m.schema)}</Code>
        </div>
      ))}
      <div>
        <Typography.Text strong>{t("Responses")}</Typography.Text>
        {Object.entries(op.responses ?? {}).map(([status, r]) => {
          const content = r.content && Object.entries(r.content)[0];
          const isError = Number(status) >= 400;
          return (
            <Flex key={status} gap={8} align="flex-start" style={{ marginTop: 6 }}>
              <Tag color={isError ? "default" : "success"} style={{ minWidth: 44, textAlign: "center" }}>{status}</Tag>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Typography.Text type="secondary">{r.description}</Typography.Text>
                {content && !isError && <Code>{typeText(content[1].schema)}</Code>}
              </div>
            </Flex>
          );
        })}
      </div>
    </Flex>
  );
}

export function ApiDocs() {
  const doc = useLoad(() => get<Doc>("/openapi.json"), []);
  const [filter, setFilter] = useState("");
  const d = doc.data;

  const groups = useMemo(() => {
    if (!d) return [];
    const f = filter.trim().toLowerCase();
    const ops = Object.entries(d.paths).flatMap(([path, methods]) =>
      Object.entries(methods).map(([method, op]) => ({ path, method, op })))
      .filter(({ path, op }) => !f || path.toLowerCase().includes(f) || (op.summary ?? "").toLowerCase().includes(f));
    return (d.tags ?? []).map((tag) => ({ tag, ops: ops.filter((o) => o.op.tags?.[0] === tag.name) })).filter((g) => g.ops.length);
  }, [d, filter]);

  const schemas = d?.components?.schemas ?? {};
  return (
    <>
      <PageHeader title={t("API reference")}
        sub={d ? <>{t("Every endpoint of this server, generated from the code.")} <a href="/api/openapi.json" target="_blank" rel="noreferrer">openapi.json</a> · v{d.info.version}</> : undefined}
        extra={<Input.Search placeholder={t("Filter by path or summary")} allowClear style={{ width: 260 }} onChange={(e) => setFilter(e.target.value)} />} />
      <ErrorAlert error={doc.error} />
      <Loading ready={doc.ready} rows={10}>
        {d && (
          <Row gutter={16}>
            <Col xs={24} lg={18}>
              <Card size="small" style={{ marginBottom: 16 }}>
                <Typography.Paragraph style={{ marginBottom: 6 }}>{t("All endpoints are under /api. Agents and scripts send an API key: Authorization: Bearer sk-chipmunk-…")}</Typography.Paragraph>
                <Typography.Text type="secondary">{t("Errors are { error, message }. Decide by error (the code); message is for people and may change.")}</Typography.Text>
              </Card>
              {groups.map(({ tag, ops }) => (
                <Card key={tag.name} id={`tag-${tag.name}`} size="small" style={{ marginBottom: 16 }}
                  title={<>{tag.name} {tag.description && <Typography.Text type="secondary" style={{ fontWeight: 400 }}>· {tag.description}</Typography.Text>}</>}>
                  <Collapse ghost size="small" items={ops.map(({ path, method, op }) => ({
                    key: `${method} ${path}`,
                    label: (
                      <Flex gap={10} align="center" wrap>
                        <Tag color={METHOD_COLOR[method]} style={{ width: 62, textAlign: "center", fontFamily: "ui-monospace, monospace" }}>{method.toUpperCase()}</Tag>
                        <Typography.Text code>{path}</Typography.Text>
                        <Typography.Text type="secondary">{op.summary}</Typography.Text>
                      </Flex>
                    ),
                    children: <OperationView op={op} />,
                  }))} />
                </Card>
              ))}
              <Card size="small" title={t("Schemas")} id="schemas">
                {Object.entries(schemas).map(([name, s]) => (
                  <div key={name} id={anchorOf(name)} style={{ marginBottom: 12 }}>
                    <Typography.Text strong>{name}</Typography.Text>
                    {s.description && <Typography.Text type="secondary"> · {s.description}</Typography.Text>}
                    <Code>{typeText({ ...s, description: undefined })}</Code>
                  </div>
                ))}
              </Card>
            </Col>
            <Col xs={0} lg={6}>
              <Anchor offsetTop={80} items={[
                ...groups.map(({ tag, ops }) => ({ key: tag.name, href: `#tag-${tag.name}`, title: `${tag.name} (${ops.length})` })),
                { key: "schemas", href: "#schemas", title: t("Schemas") },
              ]} />
            </Col>
          </Row>
        )}
      </Loading>
    </>
  );
}
