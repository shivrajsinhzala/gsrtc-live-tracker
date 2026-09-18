/* Ashok Dabhi - Vajepar Dholi Website Interactions */

(function () {
  'use strict';

  // ===== Navbar scroll effect =====
  const navbar = document.getElementById('navbar');
  const onScroll = () => {
    if (window.scrollY > 30) navbar.classList.add('scrolled');
    else navbar.classList.remove('scrolled');
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // ===== Mobile menu toggle =====
  const menuToggle = document.getElementById('menuToggle');
  const navLinks = document.getElementById('navLinks');
  menuToggle.addEventListener('click', () => {
    menuToggle.classList.toggle('open');
    navLinks.classList.toggle('open');
  });
  // Close mobile menu when a link is clicked
  navLinks.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      menuToggle.classList.remove('open');
      navLinks.classList.remove('open');
    });
  });

  // ===== Reveal on scroll =====
  const revealEls = document.querySelectorAll(
    '.section-title, .section-desc, .service-card, .feature, .testimonial, ' +
    '.gallery-item, .about-image, .about-text, .contact-info, .contact-form-wrap, .cta-content'
  );
  revealEls.forEach((el) => el.classList.add('reveal'));

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          io.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
  );
  revealEls.forEach((el) => io.observe(el));

  // ===== Booking form (client-side only, mailto fallback) =====
  const form = document.getElementById('bookingForm');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = new FormData(form);
      const name = (data.get('name') || '').toString().trim();
      const phone = (data.get('phone') || '').toString().trim();
      const email = (data.get('email') || '').toString().trim();
      const eventType = (data.get('eventType') || '').toString().trim();
      const eventDate = (data.get('eventDate') || '').toString().trim();
      const loc = (data.get('eventLocation') || '').toString().trim();
      const msg = (data.get('message') || '').toString().trim();

      if (!name || !phone || !eventType) {
        alert('કૃપા કરી નામ, ફોન અને ઇવેન્ટનો પ્રકાર ભરો.\nPlease fill in Name, Phone and Event Type.');
        return;
      }

      // Compose WhatsApp message
      const text =
        `નમસ્તે Ashokbhai, I would like to book your dhol.%0A%0A` +
        `*Name:* ${encodeURIComponent(name)}%0A` +
        `*Phone:* ${encodeURIComponent(phone)}%0A` +
        (email ? `*Email:* ${encodeURIComponent(email)}%0A` : '') +
        `*Event Type:* ${encodeURIComponent(eventType)}%0A` +
        (eventDate ? `*Event Date:* ${encodeURIComponent(eventDate)}%0A` : '') +
        (loc ? `*Location:* ${encodeURIComponent(loc)}%0A` : '') +
        (msg ? `%0A*Details:* ${encodeURIComponent(msg)}` : '');

      const whatsappUrl = `https://wa.me/910000000000?text=${text}`; // replace 0000000000 with real number
      const mailto = `mailto:info@vajepardholi.com?subject=${encodeURIComponent(
        'Booking Request from ' + name
      )}&body=${decodeURIComponent(text.replace(/%0A/g, '\n'))}`;

      // Show a friendly confirmation and offer WhatsApp / email
      const confirmed = confirm(
        `ધન્યવાદ, ${name}! Your request has been prepared.\n\n` +
        `Click OK to open WhatsApp to send your enquiry directly to Ashokbhai.\n` +
        `Click Cancel to send via email instead.`
      );
      if (confirmed) {
        window.open(whatsappUrl, '_blank', 'noopener');
      } else {
        window.location.href = mailto;
      }

      form.reset();
    });
  }

  // ===== Smooth scroll for anchor links (fallback, modern browsers already do scroll-behavior:smooth) =====
  document.querySelectorAll('a[href^="#"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      const id = a.getAttribute('href');
      if (!id || id === '#' || id.length < 2) return;
      const target = document.querySelector(id);
      if (!target) return;
      e.preventDefault();
      const top = target.getBoundingClientRect().top + window.scrollY - 72;
      window.scrollTo({ top, behavior: 'smooth' });
    });
  });

  // ===== Update current year in footer =====
  const yearEls = document.querySelectorAll('[data-year]');
  const y = new Date().getFullYear();
  yearEls.forEach((el) => (el.textContent = y));
})();
