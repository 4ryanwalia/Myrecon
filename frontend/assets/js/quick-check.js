/* Quick username check on guide pages: hands the handle to the main
 * username search on the homepage through its #tool=username&q= deep link,
 * which fills the box and keeps the handle out of the address bar after it
 * is read. Without JavaScript the form still opens the homepage tool. */
(function () {
  'use strict';
  var forms = document.querySelectorAll('form[data-quick-check]');
  for (var i = 0; i < forms.length; i++) {
    forms[i].addEventListener('submit', function (event) {
      event.preventDefault();
      var input = this.querySelector('input[name="q"]');
      var value = (input && input.value || '').trim().replace(/^@+/, '');
      if (!value) { if (input) input.focus(); return; }
      window.location.href = '/#tool=username&q=' + encodeURIComponent(value);
    });
  }
})();
