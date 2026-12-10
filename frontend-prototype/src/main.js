import { navGroups, pages, routeAliases } from './pages.js'

const main = document.querySelector('#prototype-main')
const desktopNav = document.querySelector('#desktop-nav')
const mobileNav = document.querySelector('#mobile-nav-links')
const mobileDetails = document.querySelector('.mobile-nav')
const elderToggle = document.querySelector('#elder-toggle')
const emergencyDialog = document.querySelector('#emergency-dialog')
let focusBeforeEmergency = null

function navigationMarkup() {
  return navGroups
    .map(
      (group) => `
        <section class="nav-group">
          <h2>${group.label}</h2>
          ${group.items
            .map(([route, label]) => `<a href="#${route}" data-route="${route}">${label}</a>`)
            .join('')}
        </section>`,
    )
    .join('')
}

function currentRoute() {
  const hash = window.location.hash || '#/'
  return hash.startsWith('#/') ? hash.slice(1) : '/404'
}

function renderRoute() {
  const requestedRoute = currentRoute()
  const route = routeAliases[requestedRoute] || requestedRoute
  const page = pages[route] || pages['/404']

  document.querySelectorAll('[data-route]').forEach((link) => {
    if (link.dataset.route === route) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  })

  main.innerHTML = page
  document.title = `${main.querySelector('h1')?.textContent || '页面'}｜康护家 FE-00 合成原型`
  window.scrollTo({ top: 0, behavior: 'instant' })
  main.focus({ preventScroll: true })
}

function openEmergency() {
  focusBeforeEmergency = document.activeElement
  document.body.classList.add('overlay-open')
  emergencyDialog.showModal()
}

function closeEmergency() {
  emergencyDialog.close()
  document.body.classList.remove('overlay-open')
  focusBeforeEmergency?.focus()
}

desktopNav.innerHTML = navigationMarkup()
mobileNav.innerHTML = navigationMarkup()

elderToggle.addEventListener('click', () => {
  const enabled = document.documentElement.classList.toggle('elder-mode')
  elderToggle.setAttribute('aria-pressed', String(enabled))
  elderToggle.textContent = `老人模式：${enabled ? '开' : '关'}`
})

document.addEventListener('click', (event) => {
  const emergencyTrigger = event.target.closest('[data-open-emergency]')
  if (emergencyTrigger) openEmergency()

  if (event.target.closest('[data-close-emergency]')) closeEmergency()
  if (event.target.closest('.mobile-nav a')) mobileDetails.removeAttribute('open')
})

emergencyDialog.addEventListener('close', () => {
  document.body.classList.remove('overlay-open')
})

window.addEventListener('hashchange', renderRoute)
renderRoute()
