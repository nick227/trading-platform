import { useLocation, useNavigate } from 'react-router-dom'
import { useApp } from '../app/AppProvider'
import PaperOrderTicket from './orders/components/PaperOrderTicket.jsx'

/** Legacy confirmation links use the same account-scoped paper workflow. */
export default function OrderConfirm() {
  const location = useLocation()
  const navigate = useNavigate()
  const { state } = useApp()
  const order = location.state?.order || state.orders?.find(item => item.id === state.selectedOrderId)
  if (!order?.asset) return <main className="tl-page"><p>No order selected.</p><button onClick={() => navigate('/orders')}>Choose a stock</button></main>
  const initialMode = order.fillType === 'LIMIT' ? 'target_price' : order.fillType === 'STOP' || order.scheduledFor ? 'conditional' : 'immediate'
  return <main className="tl-page"><h1>Review paper transaction</h1>
    <PaperOrderTicket symbol={order.asset} name={order.assetName} portfolioId={order.portfolioId} initialSide={order.type === 'SELL' ? 'sell' : 'buy'} initialMode={initialMode} onClose={() => navigate('/orders')} />
  </main>
}
