import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import EntityCardModal from '../EntityCardModal'
import EntityLedgerModal from '../EntityLedgerModal'
import TalonModal from '../TalonModal'
import ServiceProofModal from '../ServiceProofModal'

/**
 * Tashkilot kartochkasini FAQAT KO'RISH rejimida ochadi (tekshiruv topilmasini o'rganish uchun).
 * Karta, hisob (ledger), talonlar va GPS isboti shu yerda; tahrirlash/to'lov/SMS yo'q — o'zgartirish kerak bo'lsa
 * admin Tashkilotlar bo'limiga o'tadi. Boshqa oyna ochilganda karta yopiladi (ustma-ust qolmasin).
 */
export default function EntityCardHost({ entityId, onClose }: { entityId: string; onClose: () => void }) {
  const navigate = useNavigate()
  const [cardOpen, setCardOpen] = useState(true)
  const [ledger, setLedger] = useState<{ id: string; name: string } | null>(null)
  const [talons, setTalons] = useState<{ id: string; name: string; cubicPrice?: number } | null>(null)
  const [proof, setProof] = useState<{ id: string; name: string; hasLocation: boolean } | null>(null)
  const noop = () => undefined

  return (
    <>
      {cardOpen && (
        <EntityCardModal
          key={entityId}
          entityId={entityId}
          readOnly
          isAdmin
          onClose={onClose}
          onChanged={noop}
          actions={{
            // readOnly rejimida bu tugmalar ko'rsatilmaydi
            onPay: noop, onSms: noop, onBlacklist: noop, onPickLocation: noop,
            onLedger: e => { setCardOpen(false); setLedger({ id: e.id, name: e.name }) },
            onTalons: e => { setCardOpen(false); setTalons({ id: e.id, name: e.name, cubicPrice: e.cubicPrice }) },
            onProof: e => { setCardOpen(false); setProof({ id: e.id, name: e.name, hasLocation: Boolean(e.lat && e.lon) }) },
            onAkt: id => navigate(`/ekohisob/akt/${id}`),
          }}
        />
      )}
      {ledger && (
        <EntityLedgerModal
          entityId={ledger.id}
          entityName={ledger.name}
          isAdmin
          readOnly
          onClose={onClose}
          onAddPayment={noop}
        />
      )}
      {talons && <TalonModal entity={talons} readOnly onClose={onClose} />}
      {proof && (
        <ServiceProofModal entityId={proof.id} entityName={proof.name} hasLocation={proof.hasLocation} onClose={onClose} />
      )}
    </>
  )
}
