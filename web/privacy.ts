import type { ToolId } from './copy.ts'

const NODE = 'Public Ink nodes'
/** What leaves the device, and to whom. An empty list is shown as "Nothing leaves this device". */
export const LEAVES: Record<ToolId, { to: string; what: string }[]> = {
  bite: [
    { to: NODE, what: 'the token address' },
    { to: 'DexScreener', what: 'the token address and its symbol, to find where it trades' },
    {
      to: 'Our server',
      what: 'the token address, only when you open a link that has it, or load the page again',
    },
    {
      to: 'If you trade here',
      what: 'your wallet address goes to the Ink nodes, and the trade to your wallet app',
    },
  ],
  pay: [
    { to: NODE, what: 'the address that gets the money, to see whether it arrived' },
    { to: 'Whoever has the link', what: 'the address, the amount, and your note' },
  ],
  dollars: [
    { to: NODE, what: 'your wallet address and the address that you pay' },
    {
      to: 'Our server',
      what: 'the signed payment, so that we can pay the network fee. It stays in memory for a short time and is never written down',
    },
    { to: 'Your wallet app', what: 'the payment, for your signature' },
  ],
  smell: [{ to: NODE, what: 'the address that you paste. Your saved addresses stay here' }],
  letgo: [
    { to: NODE, what: 'your wallet address' },
    { to: 'Your wallet app', what: 'the request to take a permission back, only when you press the button' },
  ],
  watch: [
    {
      to: 'Our server',
      what: 'your wallet address, what it should watch, and where your browser gets notifications. It keeps them, together with the warnings and up to 200 addresses you paid, until you press "Stop and delete"',
    },
    {
      to: 'The notification service of your browser',
      what: 'the warnings, encrypted so that only your browser can read them',
    },
    { to: 'Your wallet app', what: 'a text for your signature. It moves nothing' },
  ],
  siren: [
    {
      to: 'Our server',
      what: 'that you opened the list. If you turned on Night Watch in this browser, also its key',
    },
  ],
  shortlist: [
    {
      to: 'Our server',
      what: 'that you opened the list. If you turned on Night Watch in this browser, also its key, to see if you hold enough $TUFF',
    },
  ],
  onetime: [
    { to: NODE, what: 'all your one-time addresses together, to look for money in them' },
    {
      to: 'Your wallet app',
      what: 'a text for your signature. The keys made from it stay on this device and are not saved',
    },
  ],
  crowd: [
    { to: NODE, what: 'the token address' },
    { to: 'DexScreener', what: 'the token address, to find where it trades' },
  ],
  ghost: [
    { to: 'Public Ethereum nodes', what: 'what you put in and take back, with your wallet address' },
    { to: NODE, what: 'your new addresses on Ink together, to look for money in them' },
    {
      to: 'The approval server of Railgun',
      what: 'codes of your deposits, to ask whether they may move. The codes do not name you',
    },
    {
      to: 'A broadcaster',
      what: 'the finished proof with the new address and the amount. It does not contain your wallet',
    },
    {
      to: 'Your wallet app',
      what: 'a text for your signature. The keys made from it stay on this device and are not saved',
    },
    { to: 'All of them', what: 'your internet address, unless you use a VPN or Tor' },
  ],
}
