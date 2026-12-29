import type { Exit } from '../src/bite/exit.ts'
import type { CheckId, Finding, Verdict } from '../src/bite/types.ts'
import type { Secret } from '../src/secrets.ts'

/** The name is not final. This is its only place in the website, besides the title in index.html. */
export const PRODUCT_NAME = 'Tuffbo'

export type ToolId =
  | 'pay'
  | 'dollars'
  | 'bite'
  | 'crowd'
  | 'ghost'
  | 'onetime'
  | 'smell'
  | 'letgo'
  | 'watch'
  | 'shortlist'
  | 'siren'
export type Pillar = 'Payments' | 'Trading' | 'Privacy' | 'Security'

export const TOOLS: Record<ToolId, { name: string; line: string; pillar: Pillar }> = {
  pay: { name: 'Pay Link', line: 'Send a link, get paid in dollars', pillar: 'Payments' },
  dollars: {
    name: 'Dollar Account',
    line: 'Send dollars. We check the address and pay the fee',
    pillar: 'Payments',
  },
  bite: { name: 'Bite First', line: 'Find out if you can sell it before you buy', pillar: 'Trading' },
  crowd: { name: 'Fake Crowd', line: 'See if the buyers are real', pillar: 'Trading' },
  ghost: { name: 'Ghost Trade', line: 'Buy something without linking it to your wallet', pillar: 'Privacy' },
  onetime: { name: 'One-Time Address', line: 'A new address for everyone who pays you', pillar: 'Privacy' },
  smell: { name: 'Smell the Address', line: 'Spot an address that only looks right', pillar: 'Security' },
  letgo: { name: 'Let Go', line: 'Take back permissions you forgot about', pillar: 'Security' },
  shortlist: {
    name: 'Shortlist',
    line: 'New tokens on Ink that passed our tests today',
    pillar: 'Trading',
  },
  siren: {
    name: 'Siren',
    line: 'One wallet gets robbed, and everyone else hears it',
    pillar: 'Security',
  },
  watch: {
    name: 'Night Watch',
    line: 'We watch your wallet while you sleep. For $TUFF holders',
    pillar: 'Security',
  },
}

export const SITUATIONS: { text: string; problem: string; answer: string; button: string; tool: ToolId }[] = [
  {
    text: 'Somebody owes me money',
    problem: 'Asking twice is awkward. And sometimes they would pay, but they have no ETH for the fee.',
    answer: 'Send them a link. They sign once, we pay the fee, and the dollars land in your wallet.',
    button: 'Make a payment link',
    tool: 'pay',
  },
  {
    text: 'I want to buy a token',
    problem:
      'Some tokens let you buy, then block you when you try to sell. The chart looks great because nobody can get out.',
    answer: 'We try to sell it before you buy it. If nothing looks wrong, you can buy it right here.',
    button: 'Test a token',
    tool: 'bite',
  },
  {
    text: 'Everyone seems to be buying this token',
    problem: 'Hundreds of trades can come from one person. Faking a crowd is cheap.',
    answer: 'We look at the newest trades and count how many came through the same place.',
    button: 'Look at the crowd',
    tool: 'crowd',
  },
  {
    text: 'I don’t want everyone to see what I buy',
    problem: 'Anyone who knows your wallet can see everything you ever bought with it.',
    answer:
      'Buy from a new address that doesn’t point back to you. If there are too few people to blend in with, we’ll tell you to wait.',
    button: 'Buy in private',
    tool: 'ghost',
  },
  {
    text: 'I want to send dollars',
    problem: 'Send them to the wrong address and they’re gone. There’s nobody to call.',
    answer: 'We check the address against the ones you know, do a test run, and pay the network fee.',
    button: 'Send dollars',
    tool: 'dollars',
  },
  {
    text: 'I want to get paid without showing my wallet',
    problem: 'The client who pays you can look up how much you have.',
    answer: 'Give everyone who pays you a different address, and use it once.',
    button: 'Make a new address',
    tool: 'onetime',
  },
  {
    text: 'Somebody gave me an address',
    problem:
      'Scammers make addresses with the same start and end as one you trust, because those are the parts people check.',
    answer: 'We compare the whole address with the ones you saved, and tell you if it’s only a lookalike.',
    button: 'Check an address',
    tool: 'smell',
  },
  {
    text: 'I clicked something, and now I’m worried',
    problem: 'An app you used once, months ago, may still be allowed to take your tokens.',
    answer: 'See who still has permission, and take it back.',
    button: 'See my permissions',
    tool: 'letgo',
  },
]

/** What a tool shows, in small. The numbers are invented, and the page says so. A tone colours a value: bad, unsure, or gone. */
export const EXAMPLES: Record<
  ToolId,
  {
    top: string
    big?: string
    rows: [name: string, value: string, tone?: 'bad' | 'unsure' | 'gone'][]
    stamp?: string
  }
> = {
  pay: {
    top: 'You are asked for',
    big: '25.00 USDC',
    rows: [
      ['For', 'Logo design, second half'],
      ['Network fee', 'We pay it'],
    ],
    stamp: 'Paid',
  },
  bite: {
    top: 'Bite First',
    big: 'Danger found',
    rows: [
      ['Can you sell it again?', 'not at a normal price', 'bad'],
      ['Can someone take it?', 'we found no way'],
      ['Is it a copy?', 'no sign of it'],
    ],
  },
  crowd: {
    top: 'The newest 100 trades',
    big: '94 through one door',
    rows: [
      ['Through the same contract', '94', 'bad'],
      ['From everybody else', '6'],
      ['Verdict', 'This crowd looks staged', 'bad'],
    ],
  },
  ghost: {
    top: 'What an observer sees',
    big: 'One of 11 wallets',
    rows: [
      ['Your wallet', 'not connected'],
      ['New address on Ink', '0x71c4…e09a'],
      ['Bought with', '0.05 ETH'],
    ],
  },
  dollars: {
    top: 'Your dollars on Ink',
    big: '1,250.50 USDC',
    rows: [
      ['You send', '100.00'],
      ['Arrives', '100.00'],
      ['Network fee', 'We pay it'],
    ],
  },
  onetime: {
    top: 'Your one-time addresses',
    big: '3 payers, 3 addresses',
    rows: [
      ['Client', '0x3f9a…71be'],
      ['Shop', '0x9c02…a4d8'],
      ['Friend', '0xb15e…06c3'],
    ],
  },
  smell: {
    top: 'You saved 0x8f3a…c21e',
    big: 'It only looks similar',
    rows: [
      ['Saved', '0x8f3a 77b1 … c21e'],
      ['Pasted', '0x8f3a e90d … c21e', 'bad'],
      ['Next', 'Do not send anything', 'unsure'],
    ],
  },
  letgo: {
    top: 'Who can take your tokens',
    big: '2 old permissions',
    rows: [
      ['Exchange that was hacked', 'let go', 'gone'],
      ['Closed service', 'let go', 'gone'],
      ['Exchange you still use', 'you decide', 'unsure'],
    ],
  },
  watch: {
    top: 'While you were asleep',
    big: '1 token turned bad',
    rows: [
      ['Token you bought last week', 'can’t be sold', 'bad'],
      ['New permission', 'tap to take it back', 'unsure'],
      ['Your other 6 tokens', 'nothing changed'],
    ],
  },
  shortlist: {
    top: 'New in the last 24 hours',
    big: '2 passed',
    rows: [
      ['CAT, $6,200 in the pool', 'passed 4 min ago'],
      ['FROG, $3,900 on display', 'less than $1 in it', 'gone'],
      ['MOON, people trade it a lot', 'can’t be sold', 'bad'],
    ],
  },
  siren: {
    top: 'Just now on Ink',
    big: '1 wallet robbed',
    rows: [
      ['MOON left a wallet', 'nobody allowed it', 'bad'],
      ['Same trick, new wallet', 'worked again', 'bad'],
      ['Others who hold MOON', 'warned'],
    ],
  },
}

export const HOME = {
  title: 'A bodyguard for your money.',
  lead: 'Crypto has no undo button. Paste a token or an address here, and we’ll check it before you pay.',
  facts: ['Ten tools', 'No account to check something', 'We never hold your money', 'Built for Ink'],
  what: {
    title: 'You usually find out it was a scam after the money is gone.',
    text: 'Tuffbo is for the minute before that. Try a token without buying it, check an address before you send, and see who can still take money out of your wallet. If you’re happy with what you see, buy or pay on the same page.',
    steps: [
      { title: 'Paste it', text: 'The token you want to buy, or the address somebody sent you.' },
      {
        title: 'We test it',
        text: 'We buy the token in a simulation and try to sell it again. Addresses get compared letter by letter. No real money moves.',
      },
      {
        title: 'You decide',
        text: 'We tell you what we found and what we would do next. The rest is up to you.',
      },
    ],
  },
  field: 'What do you want to check?',
  empty: 'Token or wallet address',
  button: 'Check it',
  note: 'Free. No wallet needed. Never paste a recovery phrase, here or anywhere.',
  clicked: 'I already clicked something',
  reading: 'Finding out what this is',
  unread: 'We could not read this address from Ink. What is it?',
  nothing: 'This is not an address. It starts with 0x and has 42 characters.',
  secret: {
    'recovery-phrase':
      'You pasted a recovery phrase. We removed it from the page, and it did not leave this device. But anyone who has seen it can take everything. If this phrase came from a message or was ever typed into a website, move your money to a new wallet now.',
    'private-key':
      'You pasted a private key. We removed it from the page, and it did not leave this device. But anyone who has seen it can take everything. If it was ever shared, move your money to a new wallet now.',
  } satisfies Record<Secret, string>,
  situations: 'What’s bothering you?',
  situationsText: 'Pick the one that sounds familiar, and we’ll show you what we do about it.',
  problem: 'The problem',
  solution: 'What we do',
  example: 'An example with made-up numbers',
  now: {
    title: 'Is someone on a call or in a chat with you right now?',
    text: 'Don’t send, sign, or install what they tell you to. Hang up first. And don’t pay anyone who says they can get your lost money back.',
  },
  trap: {
    title: 'Can you sell it again? Find out before you buy.',
    text: 'A trap token looks completely normal until you press sell. So we press it for you. We buy a little and sell it again in a simulation, and none of it is real money.',
    lanes: [
      {
        name: 'A normal token',
        back: '$99',
        share: 99,
        stamp: 'Sold',
        why: 'It sold. The missing dollar went to the pool as a fee.',
      },
      {
        name: 'A trap',
        back: '$0',
        share: 0,
        stamp: 'Refused',
        why: 'The sale was blocked. Your $100 is stuck.',
      },
    ],
    note: 'We made these numbers up to show the idea.',
    button: 'Test a token now',
  },
  all: 'Eleven tools. Use one, or all of them.',
  allText: 'They work on their own and they work together. If a check doesn’t go through, we’ll tell you.',
  pillars: {
    Payments: 'Get paid, and send dollars.',
    Trading: 'Check it, then buy it.',
    Privacy: 'Keep your business to yourself.',
    Security: 'Catch it before it costs you.',
  } satisfies Record<Pillar, string>,
  crowd: {
    title: 'Buy it without everyone knowing it was you.',
    text: 'Every purchase you make is public, and people do look. Ghost Trade brings your money out at a new address, mixed in with other people’s. If you’d be too easy to spot, it won’t let you go yet.',
    button: 'Buy without a trail',
    you: 'You',
    slider: 'How many people put money in after you?',
    no: 'It says no.',
    yes: 'It opens.',
    count: (n: number) =>
      n === 0
        ? 'You are alone, so everybody knows that it is you.'
        : n === 1
          ? 'It is you or one other person.'
          : `It could be you or any of ${n} other people.`,
    note: (opens: number) =>
      `In this example it opens at ${opens}. The real number is between 3 and 14, and it stays secret, so that nobody can count back to you.`,
  },
  siren: {
    title: 'One wallet gets robbed. Everyone else hears it.',
    text: 'In December 2026, the wallet that made a token called INKU took coins out of 92 wallets. None of them had allowed it. It went on for five days, and 91 of them only got the token after the first theft. Nobody had warned them.',
    now: 'So we built Siren. It reads every coin that moves on Ink. When coins leave a wallet and the owner didn’t allow it, all our tools turn that token down, and the phones of $TUFF holders who have it start to ring.',
    button: 'Open the Siren',
  },
  sift: {
    title: (launched: string, passed: string) =>
      `${launched} tokens launched on Ink in 24 hours. ${passed} made our list.`,
    noNumbers: 'Thousands of tokens launch on Ink. Only a few make our list.',
    text: 'Trading sites can show $4,000 in a pool that holds less than a cent. So we look up what’s really in there, then try to sell the token before you buy it. Whatever passes goes on the Shortlist.',
    holders:
      'Hold 100,000 $TUFF and you see each token as soon as it passes, with a ping on your phone. Everyone else sees it an hour later.',
    button: 'Open the Shortlist',
  },
  night: {
    title: 'Go to bed. We’ll stay up.',
    text: 'You checked the token before you bought it. But what if the owner blocks selling next week, at three in the morning? Night Watch tests your tokens around the clock and sends a warning to your phone. It’s for wallets that hold 100,000 $TUFF.',
    button: 'Put it on duty',
  },
  token: {
    title: '$TUFF is live on Ink.',
    text: 'Hold it and you see new tokens an hour before everyone else, and we watch your wallet while you sleep. You don’t spend it or lock it up. It stays in your wallet.',
    rows: [
      [
        'One hour ahead',
        'With 100,000, the Shortlist shows you new tokens as soon as they pass our tests and pings your phone. Everyone else waits an hour.',
      ],
      [
        'Night Watch',
        'Also from 100,000. We test the tokens in your wallet all day and night, and sends you a warning when one turns bad.',
      ],
      [
        'Siren',
        'Also from 100,000. If someone’s coins get stolen and you hold the same token, your phone tells you right away.',
      ],
      [
        'Alarms',
        'With the same 100,000, your phone tells you when money leaves your wallet, when you get paid, and when a scammer plants a copied address in your history.',
      ],
      [
        'Bot key',
        'Your own bot or AI agent gets 100 token checks a day without paying for each one. Also from 100,000.',
      ],
      ['Hold 500,000', 'Everything above for five more wallets, like your cold wallet or your partner’s.'],
      ['Always', 'You’ll never need the token to check something.'],
    ],
    status:
      'If the address is different, it isn’t ours. And even the real one can drop to zero, so don’t buy it with money you need.',
    more: 'More about the token',
  },
  end: {
    title: 'Got something to check?',
    text: 'It takes less than a minute, and you don’t need a wallet.',
    check: 'Check a token',
    pay: 'Get paid with a link',
  },
  why: {
    title: 'Crypto is easier with someone looking out for you.',
    text: 'Here’s the same day, twice.',
    alone: {
      title: 'On your own',
      list: [
        'You buy a token, then find out it won’t sell.',
        'You check the first few letters of an address and hope.',
        'Anyone can see what you bought and what you have left.',
        'Your friend can’t pay you back, because they have no ETH.',
        'An app you forgot about can still take your tokens.',
      ],
    },
    together: {
      title: 'With Tuffbo',
      list: [
        'We try to sell it before you spend anything.',
        'We compare the whole address for you.',
        'You buy from a new address that doesn’t point back to you.',
        'They open a link and pay in dollars. We cover the network fee.',
        'You see who still has access, and you take it back.',
      ],
    },
    more: 'How it works, and what others can see',
    guides: 'Read the guides',
  },
  notAnAddress: 'This is not a wallet address. It starts with 0x and has 42 characters.',
}

export const BITE = {
  intro:
    'We buy the token in a simulation, sell it again, and look at who could take the money out. Nothing is really bought. If the result is clean, you can buy it here.',
  verdict: {
    danger: 'Danger found',
    'no-danger-found': 'No danger found among the things we check',
    'cannot-check': 'Can’t be checked',
  } satisfies Record<Verdict, string>,
  next: {
    danger: 'Do not buy this token. If you already hold it, try to sell a small part first.',
    'no-danger-found':
      'This is not a promise. A trap can wait, recognise our check, or change later. Taste again before every purchase, and start with a small amount.',
    'cannot-check':
      'Treat this like a warning, not like a clean result. Try again in a few minutes, or leave the token alone.',
  } satisfies Record<Verdict, string>,
  known: (name: string) =>
    `This is the published address of ${name}, so it is not a copy. We can’t test how it trades.`,
  check: {
    impostor: 'Does it pretend to be an official INK token, or ours?',
    sell: 'Can you sell it again?',
    theft: 'Can someone take it out of your wallet?',
    drain: 'Can someone empty the pool?',
  } satisfies Record<CheckId, string>,
  found: {
    sell: { clear: 'yes, in our test', danger: 'not at a normal price', unknown: 'could not be checked' },
    theft: { clear: 'we found no way', danger: 'yes', unknown: 'could not be checked' },
    drain: { clear: 'we found no way', danger: 'yes', unknown: 'could not be checked' },
    impostor: { clear: 'no sign of it', danger: 'yes', unknown: 'could not be checked' },
  } satisfies Record<CheckId, Record<Finding['status'], string>>,
  exit: {
    'code-runs':
      'The pool runs extra code when somebody takes liquidity out. This matters only if you add liquidity.',
    'keeps-a-part':
      'The pool may keep a part when somebody takes liquidity out. This matters only if you add liquidity.',
  } satisfies Partial<Record<Exit, string>>,
  twinUnknown: 'We could not look for a larger token with the same symbol.',
  change: {
    worse: 'This token has changed. Danger found now.',
    better: 'Danger was found then, but not now.',
    same: 'The result is the same as then.',
    unclear: 'The two checks can’t be compared, because one of them could not finish.',
    'not-born': 'The token did not exist yet at that block.',
  },
  againNote:
    'Both checks were run just now. The list of pools comes from today, so an old check can miss a pool that has disappeared.',
  crowd: 'See who buys it',
  badBlock: 'This link has no valid block. Start a new check instead.',
}

export const SMELL = {
  thief: (names: number, wallets: number) =>
    `Don’t send anything here. This address took coins out of ${wallets} ${wallets === 1 ? 'wallet' : 'wallets'} without permission${names > 1 ? `, with ${names} tokens` : ''}.`,
  intro:
    'Paste the address that you are about to pay. We compare it with the ones that you saved, and look at what it is on Ink.',
  new: 'You have not saved this address before',
  empty: 'You have no saved addresses to compare with',
  newNext:
    'Ask the receiver for the address in a second way, such as a phone call. Then save it here, so that you notice a copy next time.',
  sameNext: 'Every character matches the address that you saved.',
  lookalikeNext:
    'It only looks similar. Scammers make such addresses on purpose and hope that you copy the wrong one. Do not send anything.',
  kind: {
    contract: 'It is a contract, not a personal wallet. Send money only if you meant to use this contract.',
    unused:
      'It has never been used on Ink. Check every character, because money sent to a wrong address is gone.',
    delegated: 'It is a wallet that lets another program act for it.',
    wallet: 'It is a personal wallet that has been used on Ink.',
  },
  failed: 'We could not read this address from Ink, so we do not know what it is.',
  saved: 'Your saved addresses',
  savedNote: 'They stay in this browser and are never sent anywhere.',
}

export const LETGO = {
  intro:
    'When you use an exchange, you often allow it to move your tokens. The permission stays until you take it back.',
  none: 'No permissions found for the contracts on our list',
  incomplete:
    'This list is not complete. We ask about well-known contracts and tokens. A scam contract is usually not among them.',
  status: {
    active: '',
    hacked: 'This contract was hacked. Take this permission back first.',
    closed: 'This service has closed. It no longer needs this permission.',
  },
  builtIn:
    'These tokens give a contract power over every wallet. You did not give this permission, and you can’t take it back.',
  result: {
    revoked: 'The permission is gone. Ink confirmed it.',
    refused: 'You refused the request in your wallet. The permission is still there.',
    'wrong-wallet':
      'Your wallet app is connected to another address. Switch to the address above and try again.',
    failed: 'Ink did not confirm the change, so treat the permission as still there. Look again in a minute.',
  },
  noWallet:
    'No wallet app was found in this browser. Open this page in the browser where you use your wallet.',
  cost: 'Taking a permission back is a transaction and costs a small network fee.',
  delegated:
    'Another program can act for this wallet. This is normal if you turned on a smart wallet. If you did not, move your money to a new wallet.',
}

export const WALLET = {
  button: 'Connect your wallet',
  note: 'This shows us your address and nothing else. Nothing can be moved without your signature.',
  choose: 'Which wallet app do you want to use?',
  state: {
    asking: 'Look at your wallet app. It is asking you.',
    'no-wallet':
      'No wallet app was found in this browser. On a phone, open this page in the browser inside your wallet app.',
    refused: 'You refused the request in your wallet app. Nothing happened.',
    failed: 'Your wallet app did not answer. Open it, unlock it, and try again.',
  },
}

export const AMOUNT = {
  comma:
    'Please write the amount with a point, such as 1250.50. A comma means different things in different countries.',
  'too-fine': 'That is too exact. Dollars on Ink have at most six digits after the point.',
  least: 'Write an amount of at least 0.01, such as 25.00.',
}

export const PAY = {
  intro:
    'Make a link and send it to the person who owes you. They open it, sign once, and the dollars arrive in your wallet. They need no ETH, because we pay the network fee.',
  amount: 'How much?',
  dollar: 'Which dollar?',
  to: 'Which wallet gets the money?',
  useWallet: 'Use my wallet',
  noWallet: 'No wallet app was found here. Paste your address instead.',
  note: 'What is it for? (optional)',
  noteExample: 'Logo design, second half',
  many: 'Many people can use this link, for example for tips. Without this, each wallet can pay it only once.',
  make: 'Make the link',
  typo: 'One letter in this address seems to be wrong. Copy it again from your wallet.',
  unusable: 'This wallet can’t receive this payment. Check the address.',
  copy: 'Copy the link',
  copied: 'Copied',
  copyFailed: 'Your browser did not allow it. Mark the link and copy it yourself.',
  another: 'Make another',
  sendOne: 'Send it to one person. Each wallet can pay it only once.',
  sendMany: 'Everyone who has this link can pay it, as often as they like.',
  qr: 'QR code of the payment link',
  arrived: 'What arrived',
  waiting: 'Nothing yet. This list updates by itself while you keep it open.',
  receipt: 'Receipt',
  noWatch: 'Ink did not answer, so we can’t watch for the money here. The link works. Look into your wallet.',
  incomplete: 'A part of the list could not be read. Your wallet shows the full history.',
  programs: 'Programs can pay this link too. They get the terms of x402 from the same address.',
}

export const PAY_PAGE = {
  label: 'Payment',
  asks: 'You are asked for',
  note: 'Written by the person who asks. Anyone can write anything here.',
  to: 'The money goes to',
  network: 'Network',
  verify:
    'Did you expect this? If not, ask the person in another way before you pay, for example with a call. A payment can’t be taken back.',
  button: 'Connect a wallet to pay',
  once: 'Each wallet can pay this link only once, so you can’t pay it twice by mistake.',
  many: 'This link can be paid more than once.',
  broken: {
    title: 'This link does not work',
    text: 'It is not complete, or somebody changed it. Do not guess the missing part. Ask the sender for a new link.',
  },
}

type Told = { title: string; text: string }
export const PAY_STEP = {
  checking: 'Checking this payment',
  clear: 'Ready to pay',
  stranger:
    'You never saved this address. Compare it with the one that the receiver tells you in another way.',
  contract: 'The receiver is a contract, not a personal wallet. Pay only if you expected that.',
  fee: 'We pay the network fee. The full amount arrives.',
  signing: 'Look at your wallet app',
  receipt: 'Open the receipt',
  lookAgain: 'Look again',
  tryAgain: 'Try again',
  checkAgain: 'Check again',
  ownFee: 'Pay the network fee myself',
  short: 'This wallet does not hold enough of this dollar on Ink. Dollars on other networks do not count.',
  unchecked: {
    title: 'We could not check this payment',
    text: 'Ink did not answer, so we do not let you pay blindly. Try again in a minute.',
  },
  danger: {
    lookalike: {
      title: 'This is not the address that you know',
      text: 'It only looks like one that you saved. Scammers make such addresses on purpose. Do not pay.',
    },
    'token-contract': {
      title: 'This address can’t use the money',
      text: 'It belongs to the dollar itself. Money sent there is lost.',
    },
    nobody: { title: 'This address belongs to nobody', text: 'Money sent there is lost.' },
    yourself: {
      title: 'This is your own wallet',
      text: 'You would pay yourself. Send this link to the other person instead.',
    },
    'nothing-arrives': {
      title: 'The money would not arrive',
      text: 'We tried the payment without sending it, and nothing reached the receiver. Do not pay.',
    },
    'less-arrives': {
      title: 'Not everything would arrive',
      text: 'We tried the payment without sending it, and a part was missing. Do not pay.',
    },
  } satisfies Record<string, Told>,
  end: {
    paid: { title: 'Paid', text: 'Ink confirmed it. The receiver has the full amount.' },
    already: {
      title: 'This is paid already',
      text: 'Your wallet has paid this link. Nothing was taken a second time.',
    },
    unknown: {
      title: 'We do not know yet whether it arrived',
      text: 'Do not start a new payment. Look again in a moment. Looking again can’t pay twice.',
    },
    refused: { title: 'You did not sign', text: 'Nothing was paid.' },
    'wrong-wallet': {
      title: 'Your wallet app uses another address',
      text: 'Nothing was paid. Switch back to the address that you connected, then try again.',
    },
    'wrong-network': {
      title: 'Your wallet app is on another network',
      text: 'Nothing was paid. Switch to Ink in your wallet app, then try again.',
    },
    failed: {
      title: 'Your wallet app did not sign',
      text: 'Nothing was paid. Some wallet apps can’t sign this kind of payment. Unlock the app and try again.',
    },
  } satisfies Record<string, Told>,
  notPaid: {
    'would-fail': {
      title: 'Nothing was paid',
      text: 'The payment would have failed, so we did not send it. Check your balance and try again.',
    },
    'smart-wallet': {
      title: 'Nothing was paid',
      text: 'Your wallet runs a program of its own, and we can’t pay the network fee for such wallets. You can pay it yourself with a little ETH on Ink, usually far less than a cent.',
    },
    'no-eth': {
      title: 'You need a little ETH on Ink',
      text: 'Nothing was paid. This wallet holds no ETH on Ink, so it can’t pay the network fee. Add a few cents of ETH, then press the button again.',
    },
    over: {
      title: 'Nothing was paid',
      text: 'The payment did not reach Ink within ten minutes, and its time is over. You can start again.',
    },
    busy: {
      title: 'Nothing was paid',
      text: 'Too many payments came from your connection. Wait a minute and try again.',
    },
    closed: {
      title: 'Nothing was paid',
      text: 'We can’t pay the network fee right now. You can pay it yourself with a little ETH on Ink, usually far less than a cent.',
    },
  } satisfies Record<string, Told>,
}

export const DOLLAR_ACCOUNT = {
  intro:
    'Your dollars on Ink in one place. They stay in your own wallet, and we can’t touch them. Every payment is tried out before you sign it.',
  reading: 'Reading your balance',
  unread: 'Your balance could not be read',
  noEth: 'not read',
  again: 'Read again',
  receive: 'Ask for money',
  send: 'Send dollars',
  sending: 'You send',
  to: 'To which address?',
  check: 'Check this payment',
  change: 'Change something',
  next: 'Send another payment',
  name: 'Do you want to save this address? Give it a name',
  save: 'Save',
  saveNote: 'It stays in this browser. Next time we notice a copy that only looks similar.',
}

export const ONETIME = {
  intro:
    'Whoever pays your wallet can look up everything in it. Give each payer a new address instead. All of them belong to you, and nobody can see that from the addresses.',
  power:
    'Your wallet will ask you to sign the same text twice. The addresses are made from that signature. Anyone who gets this signature can take the money in all your one-time addresses, so sign this text only here.',
  open: 'Open my one-time addresses',
  closed: {
    asking: 'Look at your wallet app. It asks you to sign the same text twice.',
    refused: 'You refused the signature. Nothing happened.',
    unsupported:
      'This wallet can’t be used here, because it does not sign the same text in the same way each time. You could lose the way back to your money. Use an ordinary wallet, not a smart wallet.',
    'wrong-wallet': 'Your wallet app has switched to another account. Switch back and try again.',
    failed: 'Your wallet app did not answer. Open it, unlock it, and try again.',
  },
  make: 'Make a new address',
  ready:
    'Give this address to one payer. It takes ETH and tokens on Ink, also from an exchange that supports Ink.',
  qr: 'QR code of the address',
  copy: 'Copy the address',
  copied: { yes: 'Copied.', no: 'Your browser did not allow it. Select the address and copy it yourself.' },
  full: '20 addresses are waiting for a payment. Use one of them first. With more we could miss your money when we search for it.',
  money: 'Money in your one-time addresses',
  reading: 'Looking through your addresses',
  unread: 'Your addresses could not be read. Your money is still there. Try again in a moment.',
  none: 'No money has arrived yet',
  found: (n: number) => (n === 1 ? 'One address holds money' : `${n} addresses hold money`),
  partly:
    'Some balances could not be read, so there can be more money than you see here. Look again in a moment.',
  address: 'Address',
  holds: 'Holds',
  someToken: 'token',
  move: 'Move this money',
  again: 'Look again',
  waiting: (n: number) =>
    n === 1
      ? 'One address was given out and is not paid yet'
      : `${n} addresses were given out and are not paid yet`,
  other: 'Were you paid in another token?',
  token: 'Token address',
  look: 'Look for this token',
  tokenNote: 'We look for ETH, USDC, and USDT0 by ourselves. Any other token must be named here each time.',
  limits:
    'The node that we ask sees all these addresses together with your internet address. On another device your paid addresses are found again, but we do not know there which unpaid ones you gave out already.',
  warning:
    'Everybody can then see that this address belongs to the other one. To keep the two apart, send the money to an address that nobody knows as yours.',
  to: 'To which address?',
  mine: 'Use my connected wallet',
  now: 'Move everything now',
  same: 'This is the address that the money is in.',
  moving: 'Moving your money. Keep this page open.',
  paying: 'Look at your wallet app. It asks you to send the fee.',
  end: {
    done: 'The money arrived at the other address',
    'needs-eth': 'This address has no ETH for the network fee',
    unknown: 'We do not know yet whether it arrived. Go back and look again in a minute.',
    'too-little': 'What is left is smaller than the network fee, so it can’t be moved.',
    'fee-too-high': 'The network fee is unusually high right now, so we sent nothing. Try again later.',
    failed: 'This did not work. Go back and look again before you try once more.',
  },
  feeNote: (eth: string) =>
    `Tokens can only be moved with a little ETH. Your connected wallet can send ${eth} ETH there. Everybody can then see that the two belong together.`,
  payFee: 'Send the fee from my wallet',
  fee: {
    refused: 'You refused it. Nothing was sent.',
    'wrong-wallet': 'Your wallet app has switched to another account. Switch back and try again.',
    'wrong-network': 'Switch your wallet app to Ink and try again.',
    failed: 'The fee was not sent. Try again.',
    unknown: 'We do not know yet whether the fee arrived. Go back and look again in a minute.',
  },
  stuck: 'These tokens refuse to be moved, so they stayed:',
  back: 'Back to my addresses',
} as const

export const TRADE = {
  label: 'Trade this token',
  title: 'Buy it here',
  titleSell: 'Do you hold this token already?',
  intro:
    'You trade in the same pool that we just tested, from your own wallet. First we try out your exact amount and show you what a sale right afterwards would bring.',
  looking: 'Looking whether trading is open',
  closed: 'Trading on this website is switched off at the moment. The checks still work.',
  reading: 'Reading your wallet',
  unread: 'Your wallet could not be read, so we offer no trade.',
  again: 'Read again',
  side: 'Buy or sell',
  buy: 'Buy',
  sell: 'Sell',
  howMuchEth: 'How much ETH do you want to spend?',
  howMuchTokens: 'How many tokens do you want to sell?',
  have: 'You have',
  all: 'Sell all',
  loose: 'The price moves fast. Accept up to 3% less instead of 1%.',
  tryOut: 'Try it out first',
  trying: 'Trying it out',
  pay: 'You pay',
  get: 'You get about',
  back: 'If you sell right away',
  highLoss:
    'You would lose more than 5% at once. The pool is small for this amount, or the token takes a fee. Try a smaller amount.',
  buyNow: 'Buy now',
  sellNow: 'Sell now',
  fee: 'We take no fee. You pay the network fee, usually far less than a cent.',
  badAmount: 'Write an amount above zero, such as 0.01.',
  old: 'The check of this token is older than ten minutes. Test it again before you buy.',
  lockedBuy: 'We do not let you buy this:',
  lockedSell: 'This sale would fail:',
  moved: 'The price has moved since you looked. Here is the new result. Nothing was bought or sold.',
  noAnswer: 'Ink did not answer, so nothing was done. Try again in a minute.',
  step: {
    'approve-token': 'Permission 1 of 2: look at your wallet app',
    'approve-router': 'Permission 2 of 2: look at your wallet app',
    swap: 'Confirm the trade in your wallet app',
  },
  receipt: 'Open the receipt',
  more: 'Trade again',
  retry: 'Start again',
  end: {
    done: { title: 'Done', text: 'Ink confirmed your trade.' },
    unknown: {
      title: 'We do not know yet whether it worked',
      text: 'It was sent. Do not trade again before you have looked at the receipt, otherwise you could trade twice.',
    },
    refused: { title: 'You did not confirm', text: 'The trade did not happen.' },
    'wrong-wallet': {
      title: 'Your wallet app uses another address',
      text: 'The trade did not happen. Switch back to the address that you connected.',
    },
    'wrong-network': {
      title: 'Your wallet app is on another network',
      text: 'The trade did not happen. Switch to Ink in your wallet app.',
    },
    'price-moved': {
      title: 'The price has moved',
      text: 'You would have received less than you agreed to, so the trade did not happen.',
    },
    'switched-off': { title: 'Trading was switched off', text: 'The trade did not happen.' },
    failed: {
      title: 'The trade did not work',
      text: 'Look into your wallet app before you try again. You can remove permissions that are left over with Let Go.',
    },
  } satisfies Record<string, Told>,
}

export const CROWD = {
  intro:
    'A token can look busy because one group trades with itself. We read its newest trades from Ink and show you how many of them came through the same contract.',
  field: 'Token address',
  button: 'Look at the crowd',
  busy: 'Reading the newest trades',
  notAnAddress: 'This is not an address. Copy the address of the token, it starts with 0x.',
  verdict: {
    staged: 'This crowd looks staged',
    'one-door': 'Almost everybody came through one door',
    'few-wallets': 'Only a few wallets make the trades',
    'no-sign': 'No sign of a staged crowd',
    quiet: 'Almost nobody trades this token',
    'cannot-check': 'Can’t be checked',
  },
  next: {
    staged:
      'Nearly all trades came through one contract, and in our test an ordinary buyer could not sell at a normal price. Do not buy it because it looks popular.',
    'one-door':
      'Nearly all trades came through one contract. That can be one group, or an app that people use for this token. Do not count the volume as proof that people want it.',
    'few-wallets':
      'Three wallets made most of the trades. The volume comes from them and not from many people. Do not count it as proof that people want this token.',
    'no-sign':
      'The trades came through different contracts. That is no proof that the token is good. Test whether you can sell it before you buy.',
    quiet:
      'There are too few trades to judge a crowd. A price page can still show a high volume from earlier. It may be hard to sell.',
    'cannot-check':
      'We could not read enough about this token. Treat this like a warning, not like a clean result.',
  },
  share: 'of these trades came through the same contract',
  trades: 'Trades we read',
  wallets: 'Different wallets',
  busiest: 'Busiest wallet',
  door: 'Most used contract',
  limits:
    'We look only at the largest pool. A careful group can use many contracts, and then we do not see it.',
  bite: 'Test whether you can sell it',
} as const

export const HOW: { title: string; text: string[] }[] = [
  {
    title: 'What it does',
    text: [
      'Each tool answers one question, such as whether a token can be sold again. An answer is never a promise. We always name the things that we could not check.',
      'Nothing is watched in the background. A check tells you about the moment when you asked for it.',
      'We never ask for a recovery phrase or a private key. If a page that looks like this one does, close it.',
    ],
  },
  {
    title: 'Who can see what',
    text: [
      'Our server sees your internet address and when you visit. It keeps no log of either.',
      'If you turn on Night Watch, our server keeps your wallet address, what it watches, up to 200 addresses you paid, and the warnings. Press "Stop and delete" and all of it is gone.',
      'The public Ink nodes see the addresses and tokens that you check, together with your internet address. A VPN or Tor hides where you are from them.',
      'DexScreener sees which token you check in Bite First.',
      'Your saved addresses never leave your device.',
    ],
  },
  {
    title: 'What can still go wrong',
    text: [
      'Our server delivers this page. If somebody breaks into it, they could change the page. A fake copy of this website could do the same, so check the address in the bar.',
      'New tricks appear every day. A result without a danger means only that we did not recognise one.',
      'A token can change an hour after we test it. We can’t tell you whether the person who asks for money is honest, and we can’t get money back once it’s gone.',
    ],
  },
  { title: 'Who we are not', text: ['This project is not affiliated with Kraken or Ink.'] },
]
export const FOOTER = 'Not affiliated with Kraken or Ink.'
export const X_ACCOUNT = { name: '@tuffboAI', href: 'https://x.com/tuffboAI' }
export const CODE = 'https://github.com/Tuffbo/tuffbo-ink'

export const GHOST = {
  intro:
    'Everybody can read what your wallet buys. Ghost Trade puts your ETH among the money of other people and lets a part of it come out at a new address on Ink. You buy from there.',
  steps: [
    'Put ETH in from your wallet, on Ethereum. Everybody can see this.',
    'Wait at least an hour. The more people put money in after you, the harder it is to tell which money is yours.',
    'Take a part out to a new address on Ink, and buy there. Your wallet does not appear.',
  ],
  power:
    'Your wallet will ask you to sign the same text twice. The keys to your private money are made from that signature. Anyone who gets it can take that money, so sign this text only here.',
  open: 'Open my private balance',
  inside: 'Your private balance on Ethereum',
  loading: 'Opening your private balance. It usually takes about ten seconds, and longer on an older phone.',
  reading: 'Reading your private balance',
  total: 'Inside',
  checking: 'Checking what can leave now',
  notChecked:
    'The approval server did not answer, so money can look held although it is free. Look again in some minutes.',
  notLoaded: 'The private part could not be loaded. Your money is still there. Try again in a minute.',
  unread: 'Your private balance could not be read. Your money is still there.',
  again: 'Look again',
  ready: 'Ready to use',
  waiting: 'Held for about an hour',
  change: 'Change, waiting for its approval',
  in: 'Put ETH in',
  howMuchIn: 'How much ETH?',
  inNote:
    'The least is 0.01 ETH. Railgun keeps 0.25% when it goes in and 0.25% when it comes out. Put in more than you want to take out, because the fee is paid from the rest.',
  put: 'Put it in',
  putting: 'Look at your wallet app, and keep this page open.',
  putDone: 'Your ETH is in. It can leave in about an hour.',
  tooLittle: 'Put in at least 0.01 ETH, written like 0.05.',
  out: 'Take a part out to Ink',
  howMuch: 'How much?',
  whyAmounts: 'Only common amounts are offered, and never everything. An unusual amount would point to you.',
  crowd: (n: number) =>
    `${n} other wallets put in enough money after you. An observer can’t tell which of them this is. Some of them can belong to the same person.`,
  wait: (minutes: number) => `Your newest deposit is held for about ${minutes} more minutes.`,
  few: (have: number, more: number) =>
    `${have === 0 ? 'Nobody else has' : have === 1 ? 'Only one other wallet has' : `Only ${have} other wallets have`} put in a similar amount after you so far. If you take it out now, somebody who looks closely can guess that it’s yours. We’d wait for ${more} more. That can take a day or longer.`,
  anyway: 'Take it out now anyway',
  see: 'Show me the cost',
  asking: 'Asking for prices. This takes up to a minute.',
  noOffer: 'Nobody offers to send it right now. Your money did not move. Try again in some minutes.',
  full: 'Too many new addresses are waiting for money. Use one of them first.',
  feeTooHigh: (fee: string) =>
    `Sending costs ${fee} right now, and that is more than what is left. Choose a smaller amount, or put more in.`,
  cost: 'What it costs',
  arrives: 'Arrives on Ink',
  fee: 'Fee for the sender and the network',
  keeps: 'Railgun keeps',
  to: 'New address',
  send: 'Send it now',
  cancel: 'Not now',
  restPublic: (rest: string) =>
    `${rest} would stay inside. That is too little for another private take-out, so it can only go back to your wallet in public.`,
  sending:
    'Making the proof on this device and sending it. If nobody answers, we ask the next one. Keep this page open, up to four minutes.',
  end: {
    sent: 'It is on its way. It arrives at your new address on Ink in some minutes.',
    returned: 'The bridge did not take it. Your ETH is back in your private balance, without the fee.',
    silent:
      'We do not know yet whether it was sent. Your money is either still in your private balance or on its way. Look again in some minutes before you try once more.',
    unknown: 'It was sent, but it is not confirmed yet. Look again in some minutes before you try once more.',
    refused: 'You refused it in your wallet app. Nothing happened.',
    'wrong-wallet': 'Your wallet app has switched to another account. Switch back and try again.',
    'wrong-network': 'Your wallet app did not switch to Ethereum. Choose Ethereum there and try again.',
    'switched-off': 'New Ghost Trades are paused. You can still take your money back.',
    'no-memory':
      'This browser does not let us remember the new address, so it could be used twice by mistake. Nothing was sent. Allow this website to store data, or use another browser.',
    locked: 'It can’t leave yet. Nothing was sent.',
    failed: 'This did not work. Look again before you try once more.',
  },
  back: (amount: string) => `Take ${amount} back to my wallet, visible to everybody`,
  backing: 'Making the proof. Then look at your wallet app, and keep this page open.',
  backDone: 'Your ETH is back in your wallet.',
  limits:
    'This hides which wallet bought. It does not hide the amount, the time, or your internet address. We find deposits of the last seven days here. Use one device at a time, because another one does not know a new address before money arrives there.',
  words: 'Show my recovery words',
  hideWords: 'Hide my recovery words',
  wordsNote:
    'These words open your private balance in any Railgun wallet, also without this website and for older deposits. Whoever sees them can take the money. Never type them into a website or send them to anybody.',
  onInk: 'Your new addresses on Ink',
  looking: 'Looking for your new addresses',
  inkUnread: 'Your new addresses could not be read. Your money is still there.',
  none: 'Nothing has arrived yet.',
  look: 'Look again on Ink',
  address: 'Address',
  holds: 'Holds',
  trade: 'Buy or sell from here',
  move: 'Move the money away',
  leave: 'Back to my new addresses',
  tradeNote: 'Everything here is bought and sold by your new address. Your own wallet is not asked:',
}

export const SIREN = {
  intro:
    'Some tokens let their maker take coins right out of your wallet. The first person it happens to can’t do anything. But everyone else still can, if somebody tells them.',
  asking: 'Listening…',
  noAnswer: 'We can’t reach the siren right now. We’ll keep trying while this page is open.',
  starting: 'The siren is starting up. This takes a moment.',
  quiet: (time: string) => `All quiet. We’ve seen no theft in the last ${time}.`,
  ringing: 'A token robbed somebody in the last 24 hours. Look below before you buy anything.',
  read: (n: string, time: string) => `We read ${n} coin movements on Ink in the last ${time}.`,
  cases: 'Tokens that robbed people',
  facts: (victims: number, days: number) =>
    `Coins were taken out of ${victims} ${victims === 1 ? 'wallet' : 'wallets'} without permission${days > 0 ? `, over ${days} ${days === 1 ? 'day' : 'days'}` : ''}.`,
  late: (late: number, all: number) => `${late} of the ${all} got their first coins after the first theft.`,
  token: 'The token',
  thief: 'Who took the coins',
  see: 'See the first theft on the explorer',
  test: 'Test this token',
  dots: {
    label: (all: number, late: number) =>
      `${all} dots, one for each robbed wallet. ${late} of them got the token after the first theft.`,
    one: 'The first one robbed',
    late: (n: number) => `${n} who got the token later, and were robbed too`,
  },
  ring: {
    title: 'Get the call in time',
    text: 'This page is free for everyone. If you hold 100,000 $TUFF, you don’t have to keep it open: when a token in your wallet robs somebody, we send a warning to your phone right away.',
    button: 'Turn on Night Watch',
    on: 'You’re covered. If a token in your wallet robs somebody, you get a warning right away.',
    all: 'Also tell me about thefts with tokens I don’t hold',
    off: 'Notifications are still off in this browser. Turn them on in Night Watch.',
  },
  how: {
    title: 'How we know it’s a theft',
    steps: [
      'We read every coin movement on Ink, block by block.',
      'If somebody else moved coins out of a wallet, we play the same move again in a simulation, on a new wallet that never allowed anything.',
      'If the coins leave that wallet too, the token doesn’t ask for permission. That’s a theft, and the siren goes off.',
    ],
    gaps: 'We can’t catch every trick. We leave out the well-known tokens, because a company like Circle can be made to freeze or take back coins by law. A quiet siren doesn’t mean a token is good, so test it before you buy.',
  },
}

export const SHORTLIST = {
  intro:
    'Our robot looks at every token that starts trading on Ink. It checks how much real money is in the pool, and then tries to sell the token. These are the ones from the last 24 hours that passed.',
  asking: 'Getting the list…',
  noAnswer: 'We can’t get the list right now. We’ll keep trying while this page is open.',
  steps: {
    launched: 'launched in the last 24 hours',
    shown: 'look like they have $1,000 or more in the pool',
    funded: 'really have it',
    passed: 'passed our tests',
  },
  list: {
    title: 'On the list now',
    none: 'Nothing here right now. Most days only a handful of tokens pass.',
    test: 'Test it again',
    crowd: 'Check the buyers',
    facts: (money: string, passed: number, tested: number) =>
      `${money} in the pool. Passed ${ago(passed)}, last tested ${ago(tested)}.`,
    note: 'Passing means we could sell it in our test and found no trap at that moment. It says nothing about the price, and many new tokens go to zero. We leave $TUFF off the list, because we can’t be a fair judge of our own token.',
  },
  early: {
    title: (count: number) =>
      count === 0
        ? 'Want to see the next one before everyone else?'
        : `${count} more passed in the last hour. Holders can already see ${count === 1 ? 'it' : 'them'}.`,
    text: 'If your wallet holds 100,000 $TUFF, you see every token as soon as it passes and can get a ping on your phone. Without it, you see the same tokens an hour later. We warn everyone about traps right away.',
    button: 'I hold $TUFF',
  },
  pings: {
    title: 'You see everything right away',
    text: 'Your wallet holds enough $TUFF, so there’s no wait for you.',
    label: 'Ping me when a new token passes',
    off: 'Notifications are still off in this browser.',
    turnOn: 'Turn them on',
  },
  traps: {
    title: 'Caught today',
    none: 'No traps with real money in them right now.',
    see: 'See why',
    why: {
      sell: 'We couldn’t sell it.',
      theft: 'Its contract can take it out of your wallet.',
      drain: 'Someone can empty its pool.',
      impostor: 'It pretends to be another token.',
    },
    facts: (volume: string, wasListed: boolean) =>
      `People traded ${volume} of it in 24 hours.${wasListed ? ' It was on our list before it turned bad.' : ''}`,
  },
  dry: {
    title: 'Passed, then the money left',
    left: (money: string) => `Only ${money} is left in the pool, so selling brings almost nothing.`,
  },
}
function ago(minutes: number): string {
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  return hours === 1 ? 'an hour ago' : `${hours} hours ago`
}

export const WATCH = {
  intro:
    'A token can be fine when you buy it and a trap a week later. Night Watch tests the tokens in your wallet again and again, and tells you when something changes. You need at least 100,000 $TUFF in the wallet.',
  start: 'Start watching',
  getTuff: 'Look at $TUFF',
  asking: 'Asking Night Watch',
  looking: 'Taking a first look at your wallet. This can take a few minutes, and you can close the page.',
  quiet: (count: number) =>
    count === 0
      ? 'On duty. We found no tokens to test yet.'
      : `On duty. We’re watching ${count} ${count === 1 ? 'token' : 'tokens'}, and nothing looks wrong right now.`,
  bad: (count: number) => `${count} ${count === 1 ? 'token looks' : 'tokens look'} bad`,
  paused:
    'Paused. This wallet holds less than 100,000 $TUFF, so you get no warnings. It starts again when the wallet holds enough.',
  get: {
    title: 'What we tell you about',
    rows: [
      ['A token turns bad', 'You can’t sell it anymore, or somebody can take it from you.'],
      ['A pool runs dry', 'More than half of the money you’d sell into is gone.'],
      [
        'A new permission',
        'Something may now move your tokens. The warning takes you to the button that stops it.',
      ],
      ['Money leaves', 'Tokens or ETH went out. If it wasn’t you, you can still save the rest.'],
      [
        'A copied address',
        'Scammers put an address in your history that looks like one you paid. We tell you before you copy it.',
      ],
      ['You got paid', 'Dollars came in, for example through your Pay Link.'],
    ],
  },
  join: {
    title: 'Already watching in another browser?',
    label: 'Code from the other browser',
    button: 'Connect this one',
    note: 'Many wallet apps can’t show notifications. Start in the wallet app, make a code there, and enter it here.',
  },
  notices: {
    title: 'Notifications',
    on: 'They’re on for this browser. Warnings come even when tuffbo.com is closed.',
    off: 'Without notifications, you only see a warning when you open this page.',
    button: 'Turn on notifications',
    test: 'Show me a test',
    testTitle: 'Tuffbo Night Watch',
    testText: 'This is a test. Real warnings look like this.',
    sent: 'We just showed you a test. If you didn’t see it, your device is hiding notifications from this browser. On Windows, open Settings, System, Notifications, and turn on your browser there. On a phone or a Mac, look for your browser under Notifications in the settings.',
    blocked:
      'Your browser is blocking notifications from us. Allow them for tuffbo.com in the browser settings, and then press the button again.',
    unsupported:
      'This browser can’t show notifications. On an iPhone, open tuffbo.com in Safari, tap Share, and then "Add to Home Screen". Open Tuffbo from there and enter a code. Inside a wallet app, make a code and enter it in your normal browser.',
    failed: 'That didn’t work. Check your connection and try again.',
  },
  warnings: {
    title: 'Warnings',
    none: 'None so far.',
    letGo: 'Look at permissions',
    look: 'Test it now',
    open: 'Open',
  },
  topics: {
    title: 'Also tell me when',
    out: 'money leaves one of my wallets',
    in: 'I get paid in dollars, from $1 up',
    always: 'You always get warnings about bad tokens, thefts, new permissions, and copied addresses.',
  },
  wallets: {
    title: 'What we’re watching',
    empty: 'No tokens to test yet. New ones show up here as they come in.',
    bad: 'Looks bad',
    test: 'Test',
    drop: 'Ignore',
    remove: 'Stop watching',
    addToken: 'Watch another token',
    add: 'Add token',
    addWallet: 'Watch another wallet',
    watch: 'Add wallet',
    addNote: 'Up to five more, if this wallet holds 500,000 $TUFF. You only paste the address.',
  },
  browsers: {
    title: 'Get warnings on your phone too',
    text: 'Make a code, open Night Watch in the other browser, and enter it there.',
    button: 'Make a code',
    once: 'It works once, for ten minutes. Whoever has it can see and change what you see here, so don’t share it.',
  },
  api: {
    title: 'A key for your bot',
    text: (checks: number) =>
      `If you run a bot or an AI agent, it can ask us about a token before it buys. This key gives it ${checks} checks a day.`,
    button: 'Make a key',
    again: 'Make a new key',
    replaces: 'A new key replaces the old one.',
    once: 'Copy it now. We can’t show it again.',
    copy: 'Copy the key',
    copied: 'Copied',
    notCopied: 'Your browser didn’t let us copy it. Mark the key and copy it by hand.',
  },
  stop: {
    title: 'Stop Night Watch',
    text: 'We delete your wallets, warnings, and key from our server.',
    button: 'Stop and delete',
    yes: 'Yes, delete everything',
    no: 'Keep watching',
    done: 'Night Watch is off, and we deleted what we had about your wallet.',
  },
  problem: {
    refused: 'You refused the request in your wallet. Nothing was started.',
    'bad-request': 'That doesn’t look right. Check it and try again.',
    'too-old':
      'That took too long. Press the button again, and check that the clock of this device is right.',
    'not-signed': 'The signature doesn’t fit this wallet. Try again with the wallet that holds your $TUFF.',
    'too-few': 'This wallet holds less than 100,000 $TUFF.',
    'too-few-for-more': 'To watch more wallets, this one has to hold at least 500,000 $TUFF.',
    full: 'Night Watch is full right now. Try again in a few days.',
    'too-many': 'That’s the limit. Take something off the list first.',
    'not-a-token': 'There’s no token at this address on Ink.',
    'signed-out': 'This browser isn’t signed in anymore. Connect your wallet again.',
    'bad-code': 'This code doesn’t work. It may be older than ten minutes. Make a new one.',
    'no-answer': 'No answer right now. Try again in a minute.',
  },
} as const
