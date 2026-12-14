import { Navigate, Route, Routes } from 'react-router-dom'
import { RequireOwner } from './routes/RequireOwner'
import Layout from './components/Layout'
import Login from './pages/Login'
import POS from './pages/POS'
import Dashboard from './pages/Dashboard'
import Branches from './pages/Branches'
import Sellers from './pages/Sellers'

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />

      {/* كل ما بداخل RequireOwner محمي للمالك فقط، وبداخل Layout (القائمة الجانبية + الشريط العلوي) */}
      <Route element={<RequireOwner />}>
        <Route element={<Layout />}>
          <Route path="/pos" element={<POS />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/branches" element={<Branches />} />
          <Route path="/sellers" element={<Sellers />} />
          {/* القادم: /invoices  /products  /inventory  /purchases  /expenses ... */}
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  )
}
