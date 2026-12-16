const $ = id => document.getElementById(id);
const email=$('email'), password=$('password'), help=$('password-help'), submit=$('continue');
function checkPassword(finished=false) {
  const length=Array.from(password.value).length;
  const valid=length>=8;
  const error=finished && !valid;
  password.setAttribute('aria-invalid',String(error));
  help.textContent=error ? 'Use at least 8 characters.' :
    (valid || document.activeElement!==password ? '' : 'At least 8 characters');
  help.classList.toggle('error',error);
  return valid;
}
password.onfocus=()=>checkPassword();
password.oninput=()=>checkPassword();
password.onblur=()=>checkPassword(password.value.length>0);
$('show').onclick=()=>{
  const reveal=password.type==='password';
  password.type=reveal?'text':'password';
  $('show').textContent=reveal?'Hide':'Show';
  $('show').setAttribute('aria-label', $('show').textContent+' password');
  password.focus();
};
email.oninput=()=>{email.removeAttribute('aria-invalid');$('email-status').textContent='';};
$('register').onsubmit=async event=>{
  event.preventDefault();
  if (submit.disabled) return;
  if (!email.validity.valid) {
    $('email-status').textContent='Enter a valid email address.';
    email.setAttribute('aria-invalid','true');email.focus();
    checkPassword(!!password.value);return;
  }
  if (!checkPassword(true)) return;
  const status=$('registration-status');
  status.textContent='';submit.disabled=true;submit.textContent='Creating account…';
  $('hosted').hidden=true;
  try {
    const {issuer,clientId}=await (await fetch('/api/auth/registration')).json();
    const origin=new URL(issuer);
    if (origin.protocol!=='https:' || !origin.hostname.endsWith('.auth0.com') || !clientId) throw Error();
    // No credentials are posted to the Margin backend or written to browser storage.
    const response=await fetch(origin.origin+'/dbconnections/signup',{
      method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
      redirect:'error',signal:AbortSignal.timeout(12000),
      body:JSON.stringify({client_id:clientId,connection:'Username-Password-Authentication',
        email:email.value.trim(),password:password.value})
    });
    const data=await response.json();
    if (!response.ok) {
      if (data.code==='invalid_password') {
        help.textContent='Choose a different password with at least 8 characters.';
        help.classList.add('error');password.setAttribute('aria-invalid','true');return;
      }
      throw Error();
    }
    $('register').reset();
    $('registration').hidden=true;$('success').hidden=false;$('success').querySelector('h1').focus();
  } catch {
    status.textContent='Could not confirm registration. Sign in if you already have an account, or continue on Auth0.';
    $('hosted').hidden=false;
  } finally {submit.disabled=false;submit.textContent='Create account';}
};
