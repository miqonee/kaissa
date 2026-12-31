export interface EmailContent {
  subject: string;
  preview: string;
  title: string;
  intro: string;
  focus: { label: string; code: string; expiry: string; hint: string } | { action: string } | { detail: string };
  warning?: string;
  note: string;
}

interface LayoutOptions {
  locale: 'ru' | 'en';
  home: string;
  footer: string;
  cid: string;
}

const sans = "Arial, 'Helvetica Neue', sans-serif";
const serif = "Georgia, 'Times New Roman', serif";
const table = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';

function escape(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function centerpiece(copy: EmailContent['focus'], home: string) {
  if ('code' in copy) {
    // One uninterrupted text node keeps selection and one-time-code autofill intact.
    return `<table ${table} width="100%" style="width:100%">
      <tr>
        <td align="center" class="dc-ticket" bgcolor="#f7f1df" style="border:1px solid #e1cc9a;border-radius:12px;padding:20px 4px 18px">
          <div class="dc-time" style="font:bold 14px/21px ${sans};color:#6b582c;padding-bottom:3px">${escape(copy.label)}</div>
          <div class="dc-number" dir="ltr" style="font-family:'Courier New',monospace;font-size:40px;font-weight:bold;line-height:49px;color:#183f33;letter-spacing:7px;padding-left:7px;white-space:nowrap;-webkit-user-select:all;user-select:all">${escape(copy.code)}</div>
          <div class="dc-time" style="font-family:${sans};font-size:14px;line-height:21px;color:#6b582c;padding-top:3px">${escape(copy.expiry)}</div>
        </td>
      </tr>
      <tr><td align="center" class="dc-note" style="font:14px/21px ${sans};color:#625e52;padding:12px 8px 0">${escape(copy.hint)}</td></tr>
    </table>`;
  }
  if ('action' in copy) {
    return `<table ${table}>
      <tr><td class="dc-button" bgcolor="#1e4437" style="border-radius:8px;mso-padding-alt:13px 22px">
        <a href="${home}" style="display:inline-block;padding:13px 22px;font:bold 16px/22px ${sans};color:#fff9e9;text-decoration:none">${escape(copy.action)}</a>
      </td></tr>
    </table>`;
  }
  return `<div class="dc-detail" style="font:bold 15px/22px ${sans};color:#1e4437">${escape(copy.detail)}</div>`;
}

// Tables, inline styles and bgcolor are the baseline. The media queries are enhancements.
export function renderHtml(copy: EmailContent, options: LayoutOptions) {
  const { locale, home, footer, cid } = options;
  return `<!doctype html>
<html lang="${locale}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <meta name="format-detection" content="telephone=no,date=no,address=no,email=no">
  <title>${escape(copy.subject)}</title>
  <style>
    table { border-spacing: 0; mso-table-lspace: 0; mso-table-rspace: 0 }
    .dc-title, .dc-body, .dc-note { text-wrap: pretty }
    .dc-number a { color: inherit !important; text-decoration: none !important }
    @media only screen and (min-width: 501px) {
      .dc-number { font-size: 44px !important; line-height: 52px !important; padding-left: 9px !important; letter-spacing: 9px !important }
    }
    @media only screen and (max-width: 500px) {
      .dc-margin { padding: 18px 10px !important }
      .dc-content { padding: 25px 22px 26px !important }
      .dc-title { font-size: 26px !important; line-height: 32px !important }
      .dc-number { font-size: 35px !important; line-height: 43px !important; padding-left: 6px !important; letter-spacing: 6px !important }
      .dc-ticket { padding: 15px 3px !important }
      .dc-focus { padding: 21px 0 !important }
      .dc-footer { display: block !important; margin-top: 5px !important }
      .dc-separator { display: none !important }
    }
    @media (prefers-color-scheme: dark) {
      .dc-page { background-color: #161512 !important }
      .dc-card { background-color: #23211d !important; border-color: #433e32 !important }
      .dc-title, .dc-warning { color: #fbf5e5 !important }
      .dc-body { color: #e1ddcf !important }
      .dc-ticket { background-color: #14392e !important; border-color: #497561 !important }
      .dc-number, .dc-detail { color: #ffe2a1 !important }
      .dc-time { color: #e1eadc !important }
      .dc-note, .dc-legal { color: #c3bdad !important }
      .dc-link { color: #e4c57c !important }
      .dc-button { background-color: #2a6250 !important }
    }
  </style>
</head>
<body class="dc-page" style="margin:0;padding:0;background-color:#f2efe6;-webkit-text-size-adjust:100%">
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${escape(copy.preview)}${'&zwnj;&nbsp;'.repeat(60)}</div>
  <table ${table} class="dc-page" width="100%" bgcolor="#f2efe6" style="width:100%">
    <tr><td class="dc-margin" align="center" style="padding:36px 12px">
      <!--[if mso]><table role="presentation" width="560" align="center"><tr><td><![endif]-->
      <table ${table} width="100%" align="center" class="dc-card" bgcolor="#fffdf8" style="width:100%;max-width:560px;border:1px solid #ded8c8;border-radius:18px;border-collapse:separate;overflow:hidden">
        <tr><td bgcolor="#193e33" align="center" style="border-radius:17px 17px 0 0">
          <img src="cid:${cid}" width="560" alt="DuoChess" style="display:block;width:100%;max-width:560px;height:auto;border:0;border-radius:17px 17px 0 0;font:bold 28px/68px ${serif};color:#fff4d9">
        </td></tr>
        <tr><td class="dc-content" align="left" style="padding:32px 7% 35px">
          <h1 class="dc-title" style="font-family:${serif};font-size:33px;font-weight:bold;line-height:40px;letter-spacing:-0.6px;color:#183f33;margin:0 0 12px">${escape(copy.title)}</h1>
          <p class="dc-body" style="margin:0;font:16px/25px ${sans};color:#413f36">${escape(copy.intro)}</p>
          <div class="dc-focus" style="padding:25px 0">${centerpiece(copy.focus, home)}</div>
          <p class="dc-note" style="font:15px/23px ${sans};color:#625e52;margin:0">${copy.warning ? `<strong class="dc-warning" style="color:#34352b">${escape(copy.warning)}</strong><br>` : ''}${escape(copy.note)}</p>
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
      <div class="dc-legal" style="font:13px/19px ${sans};color:#6b6659;padding:20px 0 0;text-align:center">
        <a class="dc-link" href="${home}" style="font-weight:bold;text-decoration:underline;color:#265344">duochess.ru</a><span class="dc-separator">&nbsp; &nbsp;·&nbsp; &nbsp;</span><span class="dc-footer">${escape(footer)}</span>
      </div>
    </td></tr>
  </table>
</body>
</html>`;
}
