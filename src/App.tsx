import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { CreateDropPage } from './pages/CreateDropPage'
import { DropSuccessPage } from './pages/DropSuccessPage'
import { ExpiredDropPage } from './pages/ExpiredDropPage'
import { FindDropPage } from './pages/FindDropPage'
import { HomePage } from './pages/HomePage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ReceiverPage } from './pages/ReceiverPage'

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/create" element={<CreateDropPage />} />
        <Route path="/find" element={<FindDropPage />} />
        <Route path="/drop/:code" element={<ReceiverPage />} />
        <Route path="/success" element={<DropSuccessPage />} />
        <Route path="/expired" element={<ExpiredDropPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App
