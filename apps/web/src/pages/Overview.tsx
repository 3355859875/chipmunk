import type { Overview as OverviewData } from "@chipmunk/sdk";
import { ApiOutlined, BookOutlined, FileTextOutlined, KeyOutlined, TeamOutlined, UsergroupAddOutlined } from "@ant-design/icons";
import { Button, Card, Col, List, Row, Statistic, Tag, Typography } from "antd";
import type { ReactNode } from "react";
import { get } from "../api";
import { ChipmunkEmpty, ErrorAlert, Loading, PageHeader, when } from "../components/common";
import { useLoad } from "../hooks";
import { t } from "../i18n";
import { Link, navigate } from "../router";
import { useUser } from "../session";
import { actionLabel, entrySummary } from "../auditText";

function Stat({ title, value, icon, to }: { title: string; value: number; icon: ReactNode; to?: string }) {
  return (
    <Card hoverable={!!to} onClick={to ? () => navigate(to) : undefined} styles={{ body: { padding: 20 } }}>
      <Statistic title={title} value={value} prefix={<span style={{ marginInlineEnd: 6, opacity: 0.7 }}>{icon}</span>} />
    </Card>
  );
}

export function Overview() {
  const user = useUser();
  const o = useLoad(() => get<OverviewData>("/overview"), []);
  const d = o.data;
  const greeting = t("Hello, {name}", { name: user.displayName });

  return (
    <>
      <PageHeader title={greeting} sub={user.role === "admin" ? t("Everything in this deployment at a glance.") : t("The knowledge bases you can use, and what your agents have been doing.")} />
      <ErrorAlert error={o.error} />
      <Loading ready={o.ready} rows={6}>
        {d && (
          <>
            <Row gutter={[16, 16]}>
              <Col xs={12} md={6}><Stat title={t("Knowledge bases")} value={d.kbs} icon={<BookOutlined />} to="/kbs" /></Col>
              <Col xs={12} md={6}><Stat title={t("Documents")} value={d.docs} icon={<FileTextOutlined />} /></Col>
              <Col xs={12} md={6}><Stat title={t("Agent searches, last 7 days")} value={d.agentQueries7d} icon={<ApiOutlined />} to={user.role === "admin" ? "/admin/audit?action=agent." : undefined} /></Col>
              <Col xs={12} md={6}><Stat title={t("My active API keys")} value={d.activeKeys} icon={<KeyOutlined />} to="/agents" /></Col>
              {d.admin && (
                <>
                  <Col xs={12} md={6}><Stat title={t("Active users")} value={d.admin.users} icon={<TeamOutlined />} to="/admin/members" /></Col>
                  <Col xs={12} md={6}><Stat title={t("Groups")} value={d.admin.groups} icon={<UsergroupAddOutlined />} to="/admin/members?tab=groups" /></Col>
                </>
              )}
            </Row>

            {d.kbs === 0 ? (
              <Card style={{ marginTop: 16 }}>
                <ChipmunkEmpty title={user.role === "admin" ? t("No knowledge bases yet") : t("You have not been given a knowledge base yet")}>
                  {user.role === "admin" ? t("Create one, then choose who may read or edit it.") : t("Ask an administrator or a knowledge base manager to add you.")}
                </ChipmunkEmpty>
                {user.role === "admin" && <div style={{ textAlign: "center", marginTop: 12 }}><Button type="primary" onClick={() => navigate("/kbs?new=1")}>{t("New knowledge base")}</Button></div>}
              </Card>
            ) : (
              <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
                <Col xs={24} lg={d.admin ? 12 : 24}>
                  <Card title={t("Recently updated")} extra={<Link to="/kbs">{t("All knowledge bases")}</Link>}>
                    <List dataSource={d.recentDocs} locale={{ emptyText: t("No documents yet") }}
                      renderItem={(doc) => (
                        <List.Item extra={<Typography.Text type="secondary">{when(doc.updatedAt)}</Typography.Text>}>
                          <List.Item.Meta avatar={<FileTextOutlined style={{ fontSize: 18, marginTop: 4 }} />}
                            title={<Link to={`/doc/${doc.id}`}>{doc.title}</Link>}
                            description={<Tag>{doc.kbName}</Tag>} />
                        </List.Item>
                      )} />
                  </Card>
                </Col>
                {d.admin && (
                  <Col xs={24} lg={12}>
                    <Card title={t("Recent activity")} extra={<Link to="/admin/audit">{t("Audit log")}</Link>}>
                      <List dataSource={d.admin.recentActivity}
                        renderItem={(e) => (
                          <List.Item extra={<Typography.Text type="secondary">{when(e.at)}</Typography.Text>}>
                            <List.Item.Meta title={<span>{e.actor?.name ?? t("anonymous")} · {actionLabel(e.action)}</span>}
                              description={entrySummary(e) || undefined} />
                          </List.Item>
                        )} />
                    </Card>
                  </Col>
                )}
              </Row>
            )}
          </>
        )}
      </Loading>
    </>
  );
}
