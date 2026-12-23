import { Link } from "react-router-dom";

export function NotFoundPage() {
  return (
    <main className="full-page-state">
      <section className="state-panel state-panel--empty">
        <p className="eyebrow">404</p>
        <h1>找不到这个页面</h1>
        <p>链接可能已失效，或页面地址有误。</p>
        <Link className="button button--primary" to="/equipment">
          返回设备目录
        </Link>
      </section>
    </main>
  );
}
