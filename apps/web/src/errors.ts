import { ApiErr } from "./api";
import { getPrefs } from "./prefs";

/**
 * What to tell people for each API error code (docs/errors.md). Codes whose
 * server message names the exact problem (invalid_field) keep that message.
 * `bun test` checks that every documented code is here.
 */
export const ERROR_TEXT: Record<string, { en: string; zh: string }> = {
  invalid_body: { en: "The request was malformed.", zh: "请求格式不对。" },
  invalid_field: { en: "Check the form: ", zh: "请检查填写的内容：" },
  unauthorized: { en: "Please sign in again.", zh: "请重新登录。" },
  forbidden: { en: "You do not have permission to do this.", zh: "你没有权限做这件事。" },
  not_found: { en: "It does not exist, or you cannot see it.", zh: "不存在，或者你没有权限查看。" },
  internal: { en: "Something went wrong on the server. Check its log.", zh: "服务端出错了，请查看服务端日志。" },
  embedding_unavailable: { en: "The embedding service is unavailable.", zh: "嵌入模型服务不可用。" },
  embedding_busy: { en: "The embedding service is busy. Try again shortly.", zh: "嵌入模型正在处理请求，请稍后重试。" },
  already_set_up: { en: "This server already has an admin. Sign in instead.", zh: "已经有管理员了，请直接登录。" },
  too_many_attempts: { en: "Too many failed sign-ins. Wait a few minutes.", zh: "登录失败次数太多，请过几分钟再试。" },
  username_taken: { en: "That username is taken.", zh: "用户名已被占用。" },
  last_admin: { en: "There must be at least one active admin.", zh: "系统至少要保留一位可用的管理员。" },
  self_disable: { en: "You cannot disable yourself.", zh: "不能停用自己。" },
  group_name_taken: { en: "A group with that name exists.", zh: "已经有同名的用户组。" },
  key_expired: { en: "This API key has expired.", zh: "这把 API Key 已过期。" },
  invalid_kb: { en: "You cannot limit a key to a knowledge base you cannot read.", zh: "不能把 Key 限定到你读不到的知识库。" },
  not_a_key: { en: "Call this with an API key.", zh: "这个操作要用 API Key 调用。" },
  invalid_grant: { en: "The login code is wrong, used or expired. Run chipmunk login again.", zh: "登录码错误、已用过或已过期，请重新运行 chipmunk login。" },
  authorization_pending: { en: "Waiting for approval.", zh: "等待确认。" },
  slow_down: { en: "Polling too fast.", zh: "轮询太快。" },
  access_denied: { en: "The login was denied.", zh: "登录被拒绝。" },
  expired_token: { en: "The code expired. Start again.", zh: "代码已过期，请重新开始。" },
  slug_taken: { en: "That slug is taken.", zh: "这个 slug 已被占用。" },
  unsupported_type: { en: "This kind of file is not taken. Word (.docx), PowerPoint (.pptx), PDF, HTML, Markdown, text and PNG / JPEG / GIF / WebP images are; save old .doc / .ppt files in the new format first.", zh: "不支持这种文件。支持 Word（.docx）、PowerPoint（.pptx）、PDF、网页（.html）、Markdown、文本，以及 PNG / JPEG / GIF / WebP 图片；旧版 .doc / .ppt 请先另存为新格式。" },
  too_large: { en: "Too large: Markdown and text up to 2 MB, other files up to the server's upload limit (50 MB by default).", zh: "文件太大：Markdown 和文本不超过 2 MB，其他文件不超过服务器的上传上限（默认 50 MB）。" },
  extract_failed: { en: "The file could not be read: it may be damaged, encrypted, or not what its name says. ", zh: "读不出这个文件：可能已损坏、加密，或者内容和扩展名不符。" },
  url_not_allowed: { en: "This address cannot be imported: only public http(s) addresses; an admin can allow intranet pages.", zh: "这个网址不能导入：只收公网的 http(s) 地址；导入内网页面需要管理员开启。" },
  fetch_failed: { en: "Could not fetch the page: ", zh: "抓取网页失败：" },
};

/** A message for people, in the chosen language, for any thrown value. */
export function errorText(error: unknown): string {
  if (error instanceof ApiErr) {
    const known = ERROR_TEXT[error.code];
    if (known) {
      const text = getPrefs().lang === "zh" ? known.zh : known.en;
      // These codes' server messages name the exact problem; keep them.
      return error.code === "invalid_field" || error.code === "fetch_failed" ? text + error.message : text;
    }
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}
