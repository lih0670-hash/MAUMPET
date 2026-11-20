// WebGL 대체 그림: public/pet/stage-{1..10}.svg
// 표정을 추가하면 파일명을 stage-2-happy.svg 처럼 늘리고 여기서 고른다.
import type { PetStage } from '../lib/types'
interface Props {
  stage: PetStage
  happy?: boolean
  resting?: boolean
  size?: number
}

export default function Pet({ stage, happy = false, resting = false, size = 180 }: Props) {
  return (
    <img
      src={`/pet/stage-${stage}.svg`}
      alt={`펫 ${stage}단계`}
      width={size}
      height={size}
      className={`${happy ? 'pet-happy' : 'pet-idle'} ${resting ? 'opacity-70 grayscale-[30%]' : ''} select-none`}
      draggable={false}
    />
  )
}
