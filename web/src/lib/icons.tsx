// أيقونات SVG منقولة من ملف v8 (مسارات ثابتة موثوقة)
const IC: Record<string, string> = {pos:'<circle cx="9" cy="20" r="1.5"/><circle cx="17" cy="20" r="1.5"/><path d="M3 4h2l2.4 10.5a1 1 0 0 0 1 .8h8.7a1 1 0 0 0 1-.8L20 8H6.2"/>',dash:'<path d="M4 20v-8M10 20V5M16 20v-5M21 20H3"/>',inv:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',prod:'<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',buy:'<path d="M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8"/>',exp:'<path d="M3 7h15a3 3 0 0 1 3 3v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7l3-3h11M16 14h2"/>',acc:'<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11M9 8h6"/>',staff:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2a5 5 0 0 1 5.5 5.3"/>',out:'<path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9"/>',dl:'<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',ul:'<path d="M12 15V3M7 8l5-5 5 5M4 20h16"/>',money:'<path d="M12 3v18M16 7.5C15 6.4 13.7 6 12 6c-2.2 0-4 1-4 2.8 0 4 8 2.2 8 6.4 0 1.8-1.8 2.8-4 2.8-1.8 0-3.2-.5-4.2-1.6"/>',up:'<path d="M3 17l6-6 4 4 8-9M15 6h6v6"/>',star:'<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',avg:'<path d="M3 12h4l3-8 4 16 3-8h4"/>'}
IC.ing = '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M8 15h8"/>'
IC.sun = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'
IC.moon = '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>'
IC.branch = '<path d="M3 9l1-5h16l1 5M4 9v11h16V9M9 20v-6h6v6"/>'
IC.rep = '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 17v-3M12 17v-6M15 17v-4"/>'
IC.backup = '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>'
IC.lock = '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'
IC.shift = '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>'

export function Icon({ name, className = 'ic' }: { name: string; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: IC[name] ?? '' }}
    />
  )
}

export function Logo() {
  return (
    <svg viewBox="0 0 24 24" width={22} height={22} fill="#fff" aria-hidden="true">
      <path d="M12 2c.8 3.6 5 5.6 5 10.6A5 5 0 0 1 7 13c0-2 1-3.3 2-4.3 0 1.8.9 2.8 2 2.8C11 8 10.2 5.6 12 2z" />
    </svg>
  )
}
