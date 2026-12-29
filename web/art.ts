import type { ToolId } from './copy.ts'
import bite from './art/bite.webp'
import crowd from './art/crowd.webp'
import dollars from './art/dollars.webp'
import ghost from './art/ghost.webp'
import letgo from './art/letgo.webp'
import onetime from './art/onetime.webp'
import pay from './art/pay.webp'
import shortlist from './art/shortlist.webp'
import siren from './art/siren.webp'
import smell from './art/smell.webp'
import watch from './art/watch.webp'

/** One painting for each tool, in the style of the robot. */
export const ART: Record<ToolId, string> = {
  bite,
  crowd,
  dollars,
  ghost,
  letgo,
  onetime,
  pay,
  shortlist,
  siren,
  smell,
  watch,
}
