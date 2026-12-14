import { Navigate, Route, Routes } from 'react-router-dom'
import { RequireOwner } from './routes/RequireOwner'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />

      {/* كل ما بداخل RequireOwner محمي للمالك فقط */}
      <Route element={<RequireOwner />}>
        <Route path="/dashboard" element={<Dashboard />} />
        {/* المراحل القادمة: /branches  /sellers  /products  /reports ... */}
      </Route>

      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  )
}
