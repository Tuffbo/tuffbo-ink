import { FOOTER, PRODUCT_NAME, X_ACCOUNT } from './copy.ts'
import { MENUS } from './Header.tsx'

export function Footer() {
  return (
    <footer className="end">
      <div className="in">
        <nav aria-label="All pages">
          {MENUS.map(({ name, entries }) => (
            <section key={name}>
              <p>{name}</p>
              <ul>
                {entries.map((e) => (
                  <li key={e.href}>
                    <a href={e.href}>{e.name}</a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </nav>
        <p className="wordmark" aria-hidden="true">
          {PRODUCT_NAME}
        </p>
        <p>
          <a href={X_ACCOUNT.href} target="_blank" rel="noopener noreferrer">
            {X_ACCOUNT.name} on X
          </a>
        </p>
        <p>
          {FOOTER} <a href="/licenses.txt">Open-source licenses</a>
        </p>
      </div>
    </footer>
  )
}
