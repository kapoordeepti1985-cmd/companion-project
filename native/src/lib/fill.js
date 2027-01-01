export function fillIn(s) {
  const mail = s.support_email || 'info@mera-saathi.com', post = s.postal_address || s.registered_address
  const pairs = [
    !s.grievance_officer && ['[Full name], [designation], [company name].', 'The complaints team of [company name].'], !s.registered_address && ['[company name], [registered address], India', '[company name], India'],
    !post && [' Address: [postal address].', ''], !s.jurisdiction_city && ['Courts in [city] have', 'The courts of India have'], !s.support_phone && [' Phone: [optional phone number].', ''],
    ['[company name]', s.company_name || 'Mera Saathi'], ['[support email]', mail], ['[privacy email]', s.privacy_email || mail], ['[grievance email]', s.grievance_email || mail], ['[optional phone number]', s.support_phone],
    ['[registered address]', s.registered_address], ['[postal address]', post], ['[city]', s.jurisdiction_city], ['[Full name]', s.grievance_officer], ['[designation]', s.grievance_designation],
  ].filter((p) => p && p[1] !== undefined && p[1] !== null)
  return (text) => pairs.reduce((t, [from, to]) => t.split(from).join(to), text)
}
