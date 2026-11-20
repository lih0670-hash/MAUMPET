import { copy } from '../copy'

// 위기 표현이 보이면 저장 직후 띄운다. 상담사에게 자동으로 알리지는 않는다(기관 절차 확인 후 결정).
export default function CrisisCard({ onClose }: { onClose: () => void }) {
  return (
    <div role="alertdialog" className="rounded-2xl border border-warn/40 bg-white p-5 shadow-sm">
      <p className="text-lg font-semibold">{copy.crisis.title}</p>
      <p className="mt-2 text-sm text-muted">{copy.crisis.body}</p>
      <div className="mt-4 flex gap-2">
        <a href="tel:109" className="flex-1 rounded-xl bg-warn py-3 text-center font-semibold text-white">
          {copy.crisis.call}
        </a>
        <button onClick={onClose} className="rounded-xl border border-line px-4 py-3 text-sm">
          닫기
        </button>
      </div>
    </div>
  )
}
