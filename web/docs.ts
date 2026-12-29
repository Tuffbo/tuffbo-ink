import { HOW, X_ACCOUNT, type ToolId } from './copy.ts'

type Part = {
  title: string
  text?: string[]
  steps?: string[]
  address?: true
  list?: [name: string, text: string][]
}
export type Topic = {
  id: string
  group: 'Start here' | 'Step by step' | 'Help'
  title: string
  line: string
  tool?: ToolId
  parts: Part[]
}

const guide = (tool: ToolId, title: string, line: string, parts: Part[]): Topic => ({
  id: tool,
  group: 'Step by step',
  title,
  line,
  tool,
  parts,
})

/** The guides of the website. Every step names the button exactly as the screen does. */
export const DOCS: Topic[] = [
  {
    id: 'start',
    group: 'Start here',
    title: 'Your first check',
    line: 'No wallet and no account. It takes less than a minute.',
    parts: [
      {
        title: 'Check a token before you buy it',
        steps: [
          'Copy the address of the token. You find it on the price page of the token. It starts with 0x and has 42 characters.',
          'Paste it on the first page and press "Check it".',
          'Wait up to half a minute. We buy and sell the token in a simulation. No real money moves.',
          'Read the result, and then the line under it. That line tells you what to do next.',
        ],
      },
      {
        title: 'What the three results mean',
        list: [
          ['Danger found', 'Do not buy it. We name the danger under the result.'],
          [
            'No danger found',
            'We found none of the tricks that we know. This is not a promise. Start with a small amount.',
          ],
          [
            'Can’t be checked',
            'We could not finish the check. Treat this like a warning and try again in a few minutes.',
          ],
        ],
      },
      {
        title: 'Three rules that always help',
        list: [
          ['Never share your recovery phrase', 'We never ask for it. Nobody who helps you needs it.'],
          ['Copy addresses, do not type them', 'One wrong character sends your money to somebody else.'],
          [
            'Hang up first',
            'If somebody on a call tells you what to press, end the call. Then look at it alone.',
          ],
        ],
      },
    ],
  },
  {
    id: 'wallet',
    group: 'Start here',
    title: 'Get your wallet ready',
    line: 'You need this only to pay, buy, or move money. The checks work without it.',
    parts: [
      {
        title: 'Connect a wallet',
        steps: [
          'Install a wallet app, such as a browser extension. On a phone, open this website in the browser inside your wallet app.',
          'Press "Connect your wallet" in the tool that you want to use.',
          'Agree in your wallet app. This shows us your address and nothing else.',
        ],
      },
      {
        title: 'Get ETH on Ink',
        text: [
          'Ink is the network that our tools work on. Buying a token, taking back a permission, and moving money cost a small network fee, paid in ETH on Ink.',
          'Withdraw ETH from an exchange and choose the network Ink, if the exchange offers it. Or move ETH from Ethereum with a bridge. Open the bridge from the official website of Ink, never from a message or an advert.',
        ],
      },
      {
        title: 'When you need no ETH',
        list: [
          ['Paying a Pay Link', 'We pay the network fee.'],
          ['Sending from the Dollar Account', 'We pay the network fee.'],
          ['Every check', 'Nothing is sent, so there is no fee.'],
        ],
      },
    ],
  },
  guide('pay', 'Get paid with a link', 'Make a link, send it, and watch the dollars arrive.', [
    {
      title: 'Ask for money',
      steps: [
        'Open Pay Link and write how much you want. Choose USDC or USDT0.',
        'Paste the wallet address that gets the money, or press "Use my wallet".',
        'Write what it is for, if you like. The person who pays sees it.',
        'Press "Make the link". Copy it, or show the QR code.',
        'Keep the page open. The payment appears under "What arrived".',
      ],
    },
    {
      title: 'Pay a link that you got',
      steps: [
        'Open the link and compare the address with the person who sent it. Ask in a second way if you are not sure.',
        'Press "Connect a wallet to pay".',
        'Read what we found out about the address, then sign once. You need dollars on Ink, but no ETH.',
      ],
    },
    {
      title: 'If something goes wrong',
      list: [
        ['This link does not work', 'A part of it is missing. Ask the sender for a new link.'],
        [
          'We do not know yet whether it arrived',
          'Do not pay again. Press "Look again". Looking can’t pay twice.',
        ],
        ['This is not the address that you know', 'Do not pay. It is a copy that only looks similar.'],
      ],
    },
  ]),
  guide(
    'dollars',
    'Hold and send dollars',
    'See your dollars on Ink and send them without paying a network fee.',
    [
      {
        title: 'Send dollars',
        steps: [
          'Open Dollar Account and connect your wallet. Your balance appears.',
          'Under "Send dollars", write the amount and the address.',
          'Press "Check this payment". We compare the address with the ones you saved and try the payment out.',
          'Read the result, then sign in your wallet app.',
          'Save the address with a name. Next time we notice a copy that only looks similar.',
        ],
      },
      {
        title: 'Good to know',
        list: [
          ['Your dollars stay in your wallet', 'We never hold them, and we can’t move them.'],
          ['Two dollars', 'USDC and USDT0. Ask the receiver which one they want.'],
          [
            'Some wallets run a program of their own',
            'We can’t pay the fee for them. You can pay it yourself with a little ETH on Ink.',
          ],
        ],
      },
    ],
  ),
  guide('bite', 'Test a token, then buy it', 'Find out whether you can sell before you buy.', [
    {
      title: 'Test it',
      steps: [
        'Open Bite First, paste the token address, and press "Taste".',
        'Read the four answers: can you sell it again, can someone take it out of your wallet, can someone empty the pool, and does it pretend to be an official token.',
        'Press "See who buys it" to look at the crowd as well.',
      ],
    },
    {
      title: 'Buy it',
      steps: [
        'Connect your wallet and write how much ETH you want to spend.',
        'Press "Try it out first". You see what you get, and what you would get back if you sold right away.',
        'Press "Buy now" and confirm in your wallet app. We take no fee.',
        'Selling works the same way. Choose "Sell". Your wallet asks for permission twice before the first sale.',
      ],
    },
    {
      title: 'If something goes wrong',
      list: [
        ['You would lose more than 5% at once', 'The pool is too small for your amount. Try a smaller one.'],
        ['The price has moved', 'Nothing was bought. Look at the new result and decide again.'],
        ['We do not let you buy this', 'The test found a danger. The reason is written below it.'],
      ],
    },
  ]),
  guide('crowd', 'Look at who is buying', 'A busy token is not always a popular token.', [
    {
      title: 'Check the crowd',
      steps: [
        'Open Fake Crowd and paste the token address.',
        'Press "Look at the crowd". We read the newest trades from Ink.',
        'Read how many trades came through the same contract, and how many wallets made them.',
      ],
    },
    {
      title: 'What the results mean',
      list: [
        [
          'This crowd looks staged',
          'Nearly all trades came through one contract, and an ordinary buyer could not sell in our test. Stay away.',
        ],
        [
          'Almost everybody came through one door',
          'It can be one group, or an app that many people use. Do not count the volume as proof.',
        ],
        ['Only a few wallets make the trades', 'The volume comes from them and not from many people.'],
        ['Almost nobody trades this token', 'It may be hard to sell.'],
        ['No sign of a staged crowd', 'We found no pattern of one group. This says nothing about the price.'],
      ],
    },
  ]),
  guide('ghost', 'Buy without a trail', 'Your purchase does not lead back to your wallet.', [
    {
      title: 'What you need',
      list: [
        [
          'ETH on Ethereum',
          'At least 0.01 ETH, and a little more for the network fee. Put in more than you want to take out.',
        ],
        [
          'An ordinary wallet',
          'It must sign the same text in the same way twice. Some smart wallets can’t do that.',
        ],
        [
          'An hour, better a day',
          'Railgun holds new money for about an hour. After that you can take it out, but it’s hidden better once more people have put money in after you. You can close the page and come back.',
        ],
      ],
    },
    {
      title: 'Do it',
      steps: [
        'Open Ghost Trade, connect your wallet, and press "Open my private balance". Sign the same text twice. Sign it only on this website.',
        'Write how much ETH you want to put in and press "Put it in". Everybody can see this step.',
        'Come back after an hour or later. The page tells you how many others have put in a similar amount after you, and you decide whether that’s enough.',
        'Choose how much to take out and press "Show me the cost". Then press "Send it now" and keep the page open.',
        'The money arrives at a new address on Ink in some minutes. Press "Buy or sell from here".',
      ],
    },
    {
      title: 'What it hides, and what it does not',
      list: [
        ['Hidden', 'Which wallet the purchase belongs to.'],
        [
          'Not hidden',
          'The amount, the time, and your internet address. A VPN or Tor hides your internet address.',
        ],
        [
          'Do not undo it yourself',
          'If you send the new money back to your old wallet, everybody can see that both are yours.',
        ],
      ],
    },
    {
      title: 'Write down your recovery words',
      text: [
        'Press "Show my recovery words" and keep them on paper. They open your private balance in any Railgun wallet, also without this website. Whoever sees them can take the money.',
      ],
    },
  ]),
  guide('onetime', 'Receive without showing your wallet', 'Give every payer an address of its own.', [
    {
      title: 'Make an address',
      steps: [
        'Open One-Time Address, connect your wallet, and press "Open my one-time addresses". Sign the same text twice.',
        'Press "Make a new address" and give it to one payer. Make another one for the next payer.',
        'Come back later. Money that arrived is listed under "Money in your one-time addresses".',
        'Press "Move this money" and choose where it goes.',
      ],
    },
    {
      title: 'Good to know',
      list: [
        [
          'Moving money can connect addresses',
          'If you move it to your main wallet, everybody can see that both are yours.',
        ],
        [
          'Tokens need a little ETH',
          'The address must hold ETH for the network fee before tokens can leave it.',
        ],
        [
          'Another token than ETH, USDC, or USDT0',
          'Name it under "Were you paid in another token?", and we look for it.',
        ],
      ],
    },
  ]),
  guide('smell', 'Check an address', 'Scammers copy the start and the end of real addresses.', [
    {
      title: 'Compare it',
      steps: [
        'Open Smell the Address and paste the address that you are about to pay.',
        'Press "Smell". We compare every character with the addresses that you saved.',
        'If it is new, ask the receiver for it in a second way, such as a phone call.',
        'Save it with a name. From then on we notice a copy.',
      ],
    },
    {
      title: 'Good to know',
      list: [
        [
          'Your saved addresses',
          'They stay in this browser. Nobody else sees them, and another device does not have them.',
        ],
        ['Your wallet history', 'Do not copy an address from there. Scammers put their copies into it.'],
      ],
    },
  ]),
  guide('letgo', 'Take back permissions', 'An old permission can still take your tokens.', [
    {
      title: 'Clean up',
      steps: [
        'Open Let Go, paste your wallet address, and press "Look".',
        'Look at the hacked contracts first. They are marked.',
        'Press "Let go" and confirm in your wallet app. This costs a small network fee.',
      ],
    },
    {
      title: 'If you clicked something bad',
      list: [
        ['You signed something', 'Take back every permission that you do not know, now.'],
        [
          'You typed your recovery phrase somewhere',
          'Taking back permissions does not help. Make a new wallet and move everything there.',
        ],
        ['Somebody offers to get your money back', 'Do not pay. This is almost always a second scam.'],
      ],
    },
  ]),
  guide(
    'siren',
    'Hear about thefts on Ink',
    'What the siren listens for, and how to get the call on your phone.',
    [
      {
        title: 'Look at the siren',
        steps: [
          'Open the Siren. You don’t need a wallet.',
          'Read the line at the top. It says if a token robbed somebody in the last 24 hours.',
          'Press "See the first theft on the explorer" to check a case yourself.',
        ],
      },
      {
        title: 'Get the call on your phone',
        steps: [
          'Open Night Watch with a wallet that holds at least 100,000 $TUFF and press "Start watching".',
          'Turn on notifications there.',
          'When a token in your wallet robs somebody, you get a warning right away. Try to sell it before it’s your turn.',
        ],
      },
      {
        title: 'What happens in the other tools',
        text: [
          'Bite First calls the token dangerous, whatever the test says, and we don’t let you buy it here. The Shortlist drops it. Smell the Address warns you about the wallet that took the coins.',
          'We only call it a theft when the same move also works on a new wallet that never allowed anything. A permission you gave by mistake is something else. You can take those back in Let Go.',
        ],
      },
      {
        title: 'For your own program',
        text: [
          'GET https://tuffbo.com/api/siren answers with all thefts we know about. It’s open to everyone.',
        ],
      },
    ],
  ),
  guide(
    'shortlist',
    'Find new tokens that passed',
    'What the Shortlist shows, and how to see it an hour earlier.',
    [
      {
        title: 'Read the list',
        steps: [
          'Open the Shortlist. You don’t need a wallet.',
          'Look at the money in the pool first. A small pool means that a large sale brings much less.',
          'Press "Test it again" before you buy. A token can change after it passed.',
          'Press "Check the buyers" to see if real people bought it.',
        ],
      },
      {
        title: 'See it an hour earlier',
        steps: [
          'Open Night Watch with a wallet that holds at least 100,000 $TUFF and press "Start watching".',
          'Go back to the Shortlist in the same browser. New tokens now show up as soon as they pass.',
          'Turn on "Ping me when a new token passes" to get a notification.',
        ],
      },
      {
        title: 'How a token gets on it',
        text: [
          'It started trading on Ink in the last 24 hours, and its pool holds at least $1,000 that isn’t the token itself. We could sell it in a simulation, and we found no way to take it from your wallet or to empty its pool.',
          'We test every token on the list again about every ten minutes. If two tests in a row find a danger, it goes to "Caught today", and everyone sees that right away.',
          'We leave $TUFF off the list, because we can’t be a fair judge of our own token.',
        ],
      },
      {
        title: 'For your own program',
        text: [
          'GET https://tuffbo.com/api/shortlist answers with the same list. With the key from your Night Watch page in the header "Authorization: Bearer", it comes without the one-hour wait.',
        ],
      },
    ],
  ),
  guide('watch', 'Let us watch your wallet', 'For wallets that hold at least 100,000 $TUFF.', [
    {
      title: 'Start it',
      steps: [
        'Open Night Watch and connect the wallet that holds your $TUFF.',
        'Press "Start watching" and sign the text in your wallet app. It’s not a transaction and costs nothing.',
        'Press "Turn on notifications" and allow them when your browser asks. We show a test right away. If you don’t see it, turn on your browser in the notification settings of your device.',
        'Wait a few minutes for the first look. You can close the page.',
      ],
    },
    {
      title: 'On your phone',
      steps: [
        'Many wallet apps can’t show notifications. Open Night Watch in the wallet app, start it, and press "Make a code".',
        'Open tuffbo.com in your normal browser. On an iPhone, use Safari, tap Share, choose "Add to Home Screen", and open Tuffbo from there.',
        'Enter the code on the Night Watch page and press "Connect this one". Then turn on notifications.',
      ],
    },
    {
      title: 'The alarms for your money',
      list: [
        [
          'Money leaves',
          'You hear about it when ETH, dollars, or a token with a real pool goes out. Your own payments and trades count too, so you can turn this one off.',
        ],
        [
          'You got paid',
          'You hear about it when USDC or USDT0 comes in, from $1 up. You can turn this one off too.',
        ],
        [
          'A copied address',
          'Scammers make an address with the same first and last characters as one you paid, and send you nothing or almost nothing. It then sits in your history and waits to be copied. We tell you when we see one.',
        ],
        [
          'If it wasn’t you',
          'We can’t stop a payment that’s already on Ink. Take back your permissions, and move what’s left to a new wallet with a new recovery phrase.',
        ],
      ],
    },
    {
      title: 'What it can and can’t do',
      list: [
        [
          'How often',
          'We go through all wallets every few minutes. When many people use it, a round takes longer.',
        ],
        [
          'Which tokens',
          'Tokens that came in during the last 30 days, and everything after that. You can add older ones by hand.',
        ],
        [
          'What it misses',
          'NFTs, other chains, and tricks we don’t know yet. A fast scam can also be over before our next look.',
        ],
        [
          'When it’s quiet',
          'If our server or the notification service of your browser is down, no warning comes. Quiet doesn’t mean everything is fine.',
        ],
        [
          'What it can’t touch',
          'Your money. We only read what’s public on Ink, so you have to sell or take back a permission yourself.',
        ],
      ],
    },
    {
      title: 'Watch more wallets',
      text: ['With 500,000 $TUFF in your wallet, you can add up to five others. You only paste the address.'],
    },
    {
      title: 'A key for your bot',
      steps: [
        'Press "Make a key" and copy it. We show it once.',
        'Send the key along as "Authorization: Bearer YOUR_KEY" to https://tuffbo.com/api/token?address= with the token address at the end.',
        'You get the result of Bite First as JSON. The key is good for 100 checks a day.',
      ],
    },
    {
      title: 'If you sell your $TUFF',
      text: [
        'Night Watch pauses when the wallet holds less than 100,000 $TUFF, and it tells you. Buy enough back and it carries on.',
      ],
    },
  ]),
  {
    id: 'token',
    group: 'Start here',
    title: 'About $TUFF',
    line: 'Our token is live on Ink. Here’s the address, and what holding it gets you.',
    parts: [
      {
        title: 'The address',
        text: ['This is the only $TUFF that’s ours. Compare every letter, not just the first few.'],
        address: true,
      },
      {
        title: 'What you get for holding it',
        list: [
          [
            'One hour ahead',
            'From 100,000. The Shortlist shows you new tokens as soon as they pass our tests, and can ping your phone. Everyone else sees them an hour later.',
          ],
          [
            'Night Watch',
            'Also from 100,000. We test the tokens in your wallet all day and night and warn you when one turns bad.',
          ],
          [
            'Siren',
            'Also from 100,000. When a token in your wallet robs somebody else, you get a warning right away. The list of thefts is open to everyone.',
          ],
          [
            'Alarms',
            'Also from 100,000. A notification when money leaves your wallet, when you get paid in dollars, and when a copied address shows up in your history.',
          ],
          ['Bot key', 'Also from 100,000. Your own bot or AI agent gets 100 token checks a day.'],
          ['Hold 500,000', 'Night Watch looks after up to five more wallets.'],
          ['Not needed', 'All other tools are open to everyone, without a wait.'],
          ['Always', 'You’ll never need the token to check something.'],
        ],
      },
      {
        title: 'What we won’t promise',
        text: [
          'We can’t promise the token will be worth anything. The price can drop to zero, so don’t buy it with money you need.',
        ],
      },
      {
        title: 'How to spot a fake',
        text: [
          'Other tokens can use our name and our robot. If the address isn’t the one on this page, it isn’t ours.',
          'Not sure? Paste the token into Bite First. If it calls itself Tuffbo and it isn’t ours, we’ll tell you.',
          `Our X account is ${X_ACCOUNT.name}. If an account with another name sends you an address, check it here first.`,
        ],
      },
    ],
  },
  {
    id: 'how',
    group: 'Help',
    title: 'How it works',
    line: 'What we do, who can see what, and what can still go wrong.',
    parts: HOW.map(({ title, text }) => ({ title, text })),
  },
  {
    id: 'trouble',
    group: 'Help',
    title: 'When something does not work',
    line: 'The most common problems and what to do.',
    parts: [
      {
        title: 'Wallet',
        list: [
          [
            'No wallet app was found',
            'Your browser has no wallet extension. On a phone, open this page in the browser inside your wallet app.',
          ],
          [
            'Your wallet app is on another network',
            'Switch to Ink there. For putting money into Ghost Trade, switch to Ethereum.',
          ],
          [
            'Your wallet app uses another address',
            'Switch back to the address that you connected, or connect again.',
          ],
          ['You need a little ETH on Ink', 'The network fee is paid in ETH. A few cents are enough.'],
        ],
      },
      {
        title: 'Payments and trades',
        list: [
          [
            'I do not know whether it worked',
            'Do not send it again. Open the receipt or press "Look again" first.',
          ],
          ['The amount is refused', 'Write it with a point, such as 1250.50. Do not use a comma.'],
          ['Trading is switched off', 'We can pause it when something looks wrong. The checks still work.'],
        ],
      },
      {
        title: 'Checks',
        list: [
          [
            'Can’t be checked',
            'Ink did not answer in time, or the token has no pool that we know. Try again in a few minutes.',
          ],
          ['The result is different today', 'Tokens can change. The newest result counts.'],
        ],
      },
    ],
  },
  {
    id: 'words',
    group: 'Help',
    title: 'Words you will meet',
    line: 'Short explanations without jargon.',
    parts: [
      {
        title: 'Words',
        list: [
          ['Address', 'The number of a wallet or a contract. It starts with 0x.'],
          ['Contract', 'A program on the network. A token is a contract.'],
          ['Ink', 'A fast network that settles on Ethereum.'],
          [
            'Network fee',
            'What the network charges for writing something down. On Ink it is usually far less than a cent.',
          ],
          ['Permission', 'You allow a contract to move your tokens. It stays until you take it back.'],
          ['Pool', 'A pot with two tokens. You buy from it and sell into it.'],
          ['Recovery phrase', '12 or 24 words that open your whole wallet. Never type them into a website.'],
          ['Simulation', 'We play a trade through without sending it. Nothing really happens.'],
          ['USDC and USDT0', 'Tokens that are meant to be worth one US dollar each.'],
          ['x402', 'A standard that lets programs pay a link by themselves.'],
        ],
      },
    ],
  },
]
