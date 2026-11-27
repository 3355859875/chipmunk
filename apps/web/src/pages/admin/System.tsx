import type { Health } from "@chipmunk/sdk";
import { Card, Col, Descriptions, Row, Tag, Typography } from "antd";
import { get } from "../../api";
import { ErrorAlert, Loading, PageHeader, dateTime } from "../../components/common";
import { useLoad } from "../../hooks";
import { t } from "../../i18n";

const DOCS = "https://github.com/3355859875/chipmunk/blob/main/docs";

function uptime(s: number): string {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? t("{d} d {h} h", { d, h }) : h ? t("{h} h {m} min", { h, m }) : t("{m} min", { m });
}

const Cmd = ({ children }: { children: string }) => (
  <Typography.Paragraph copyable={{ text: children }} style={{ margin: "4px 0 12px" }}><code style={{ fontSize: 12.5 }}>{children}</code></Typography.Paragraph>
);

/** Admins: what is running, and how to back it up. */
export function SystemPage() {
  const health = useLoad(() => get<Health>("/health"), []);
  const h = health.data;
  return (
    <>
      <PageHeader title={t("System")} sub={t("The running server, and how to back it up and upgrade it.")} />
      <ErrorAlert error={health.error} />
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card title={t("Server")}>
            <Loading ready={health.ready}>
              {h && (
                <Descriptions column={1} items={[
                  { key: "v", label: t("Version"), children: h.version },
                  { key: "s", label: t("Status"), children: h.status === "ok" ? <Tag color="success">{t("Healthy")}</Tag> : <Tag color="error">{t("Degraded")}</Tag> },
                  { key: "db", label: t("Database"), children: <>SQLite · {t("schema version {n}", { n: h.schema })}</> },
                  { key: "up", label: t("Up since"), children: `${dateTime(h.startedAt)} (${uptime(h.uptimeS)})` },
                ]} />
              )}
            </Loading>
          </Card>
          <Card title={t("Documentation")} style={{ marginTop: 16 }}>
            <Descriptions column={1} items={[
              { key: "d", label: t("Deployment"), children: <a href={`${DOCS}/deploy.md`} target="_blank" rel="noreferrer">deploy.md</a> },
              { key: "o", label: t("Operations"), children: <a href={`${DOCS}/operations.md`} target="_blank" rel="noreferrer">operations.md</a> },
              { key: "e", label: t("Error codes"), children: <a href={`${DOCS}/errors.md`} target="_blank" rel="noreferrer">errors.md</a> },
            ]} />
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title={t("Backup and upgrade")}>
            <Typography.Paragraph type="secondary">{t("Backups are consistent copies taken while the server runs. Back up every day, and keep copies on another machine.")}</Typography.Paragraph>
            <Typography.Text strong>{t("With Docker")}</Typography.Text>
            <Cmd>docker compose exec chipmunk bun apps/server/src/admin.ts backup</Cmd>
            <Cmd>docker compose pull && docker compose up -d</Cmd>
            <Typography.Text strong>{t("From source")}</Typography.Text>
            <Cmd>bun run backup</Cmd>
            <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
              {t("The database schema upgrades itself on start. To go back to an older version, restore the backup taken before the upgrade.")}
            </Typography.Paragraph>
          </Card>
        </Col>
      </Row>
    </>
  );
}
