import { Brand } from './Brand'

/** Header of the pages that are open before launch: the brand only, because no menu page is open yet. */
export function BrandBar() {
  return (
    <header className="cover">
      <div className="wrap">
        <Brand />
      </div>
    </header>
  )
}
