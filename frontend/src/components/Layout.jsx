import { NavLink, Outlet } from 'react-router-dom'

const NAV_ITEMS = [
  { to: '/', label: 'Motility Explorer', icon: '▶' },
  { to: '/overview', label: 'Datasets Overview', icon: '◉' },
  { to: '/data', label: 'Data Management', icon: '◫' },
  { to: '/analysis', label: 'Cluster Analysis', icon: '◈' },
  { to: '/cross-species', label: 'Cross-Species', icon: '⇌' },
  { to: '/prediction', label: 'Prediction', icon: '◇' },
]

export default function Layout() {
  return (
    <div className="flex flex-col md:flex-row h-screen bg-gray-50">
      <aside className="md:w-56 shrink-0 bg-white border-b md:border-b-0 md:border-r border-gray-200 flex flex-col">
        <div className="px-4 pt-3 md:p-5 md:border-b border-gray-200">
          <h1 className="text-lg md:text-xl font-bold text-gray-900">CASA Dashboard</h1>
          <p className="hidden md:block text-sm text-gray-500 mt-1">Sperm Motility Analysis</p>
        </div>
        <nav className="flex md:flex-col md:flex-1 gap-1 p-2 md:p-3 overflow-x-auto">
          {NAV_ITEMS.map(item => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-100'
                }`
              }
            >
              <span className="hidden md:inline w-5 text-center" aria-hidden="true">{item.icon}</span>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <p className="hidden md:block p-4 border-t border-gray-200 text-xs text-gray-500">
          All computation runs in your browser. Files are never uploaded.
        </p>
      </aside>
      <main className="flex-1 min-h-0 min-w-0 overflow-auto p-4 md:p-6">
        <Outlet />
      </main>
    </div>
  )
}
