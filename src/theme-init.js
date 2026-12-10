(function () {
  try {
    const savedTheme = localStorage.getItem('clipSpectraTheme') || 'system';
    const effective = savedTheme === 'system'
      ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : savedTheme;
    document.documentElement.setAttribute('data-theme', effective);
    document.documentElement.style.backgroundColor = effective === 'light' ? '#f1f5f9' : '#08090f';
  } catch (e) {}
})();