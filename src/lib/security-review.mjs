// A scanner hit identifies a package. Only narrow, version-specific evidence
// can qualify it. Never change the deployment gates or remove a raw hit.
function assess(v, review) {
 const id=v.VulnerabilityID, name=v.PkgName, version=v.InstalledVersion;
 if(v.FixedVersion) return ['Yama mevcut', 'Düzeltilmiş sürüm '+v.FixedVersion, true];
 const debian12=review.os?.Family==='debian' && /^12(?:\.|$)/.test(review.os?.Name);
 if(debian12){
  const absent=review.components||{};
  if(id==='CVE-2023-45853' && name==='zlib1g' && version==='1:1.2.13.dfsg-1+deb12u1')
   return ['Kapsam dışı','Debian bu zlib paketinde etkilenen MiniZip kodunu derlemiyor.',false];
  if(id==='CVE-2026-16742' && ['libsystemd0','libudev1'].includes(name) && absent.homed===false)
   return ['Bileşen yok','İmajda systemd-homed bulunamadı.',false];
  if(id==='CVE-2026-91094' && name==='dpkg' && absent.source===false)
   return ['Bileşen yok','İmajda dpkg-source bulunamadı.',false];
  if(id==='CVE-2026-9538' && name==='perl-base' && absent.archive===false)
   return ['Bileşen yok','Perl modül yollarında Archive::Tar bulunamadı.',false];
  const conditions={
   'CVE-2026-41992':['gzip','1.12-1','GNU gzip ile LZH arşivi açılması'],
   'CVE-2026-54369':['libacl1','2.3.1-3','Dosya izinlerinin libacl ile sembolik bağlantı üzerinden işlenmesi'],
   'CVE-2025-69720':['libtinfo6 ncurses-base ncurses-bin','6.4-4','infocmp aracının dışarıdan gelen veriyi işlemesi'],
  };
  const condition=conditions[id];
  if(condition?.[0].split(' ').includes(name)&&condition[1]===version)
   return ['Yama bekleniyor',condition[2]+' durumunda risk var. Web akışını değiştirdiğinizde kullanımı yeniden inceleyin.',false];
 }
 return ['İnceleme gerekli','Yama veya uygulama üzerindeki etki henüz doğrulanmadı.',true];
}

export function securityReview(audit,now=Date.now()){
 const age=now-Date.parse(audit?.checkedAt);
 const review=audit?.osReview, os=audit?.os;
 if(audit?.failed||!Number.isFinite(age)||age< -60000||age>86400000||
    !Array.isArray(review?.findings)||!Number.isInteger(audit?.counts?.total)||
    !Number.isInteger(os?.HIGH)||!Number.isInteger(os?.CRITICAL)||
    review.findings.length!==os.HIGH+os.CRITICAL) return null;
 const groups=new Map();
 for(const v of review.findings){
  const [label,reason,attention]=assess(v,review);
  const key=JSON.stringify([v.VulnerabilityID,v.Severity,label,reason]);
  if(!groups.has(key))groups.set(key,{id:v.VulnerabilityID,critical:v.Severity==='CRITICAL',label,reason,attention,packages:[]});
  groups.get(key).packages.push(v.PkgName);
 }
 const findings=[...groups.values()].sort((a,b)=>Number(b.attention)-Number(a.attention)||Number(b.critical)-Number(a.critical));
 return {findings,high:os.HIGH,critical:os.CRITICAL,npm:audit.counts.total,
  packages:Object.keys(audit.vulnerabilities||{}),checkedAt:audit.checkedAt,
  attention:findings.some(f=>f.attention)||audit.counts.total>0};
}
