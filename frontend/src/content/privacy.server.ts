import type { SiteConfig } from '../root'
import { fillPlaceholders, parsePlainMarkdown, type Block } from '../components/legal/plain-markdown'
import source from './privacy.md?raw'

const BLOCKS = parsePlainMarkdown(source)

/** The privacy policy with the site's names and contact details filled in (server only). */
export function privacyBlocks(config: SiteConfig): Block[] {
  return fillPlaceholders(BLOCKS, {
    'company.legalName': config.company.legalName,
    'brand.name': config.brand.name,
    'contact.email': config.contact.email,
    'contact.phone': config.contact.phone,
    'contact.officeAddress': config.contact.officeAddress,
  })
}
