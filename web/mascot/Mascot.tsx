import { useEffect } from 'react'
import alarmed from './alarmed.webp'
import calm from './calm.webp'
import pleased from './pleased.webp'
import tasting from './tasting.webp'
import unsure from './unsure.webp'

export type Mood = 'calm' | 'tasting' | 'alarmed' | 'pleased' | 'unsure'
export const WORDS: Record<Mood, string> = {
  calm: 'calm',
  tasting: 'tasting',
  alarmed: 'alarmed',
  pleased: 'pleased',
  unsure: 'not sure',
}
const POSES: Record<Mood, string> = { calm, tasting, alarmed, pleased, unsure }

/** Tuffbo, the robot of the website, painted in five moods. */
export function Mascot({ mood }: { mood: Mood }) {
  // The other poses load after the first one, so that a result never waits for its picture.
  useEffect(() => {
    for (const pose of Object.values(POSES)) new Image().src = pose
  }, [])
  // A new key plays the short movement of the mood again.
  return (
    <div className={`mascot ${mood}`}>
      <img key={mood} src={POSES[mood]} width={800} height={800} alt={`Tuffbo is ${WORDS[mood]}.`} />
    </div>
  )
}
