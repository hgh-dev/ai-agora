// AI Agora 개인용 알림 발송. 이 프로젝트와 코드는 공유하지 마세요.
function install() {
  if(Session.getEffectiveUser().getEmail().toLowerCase() !== __ACCOUNT__) throw Error("AI Agora 가입 Gmail 계정으로 실행하세요.");
  request_({action:"connect"});
  stop();
  ScriptApp.newTrigger("deliver").timeBased().everyMinutes(5).create();
  deliver();
}
function stop() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if(t.getHandlerFunction() === "deliver") ScriptApp.deleteTrigger(t);
  });
}
function request_(data) {
  const res = UrlFetchApp.fetch("__URL__/api/action", {
    method:"post", contentType:"application/json", followRedirects:false,
    headers:{Authorization:"Bearer __TOKEN__"},
    payload:JSON.stringify(data), muteHttpExceptions:true
  });
  if(res.getResponseCode() !== 200) throw Error("AI Agora 연결 실패 " + res.getResponseCode());
  return JSON.parse(res.getContentText());
}
function deliver() {
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(1000)) return;
  try {
    const store=PropertiesService.getScriptProperties();
    const last=store.getProperty("pending");
    if(last) {
      request_(JSON.parse(last));
      store.deleteProperty("pending");
    }
    request_({action:"quota",remaining:MailApp.getRemainingDailyQuota()});
    const quota = Math.min(6, MailApp.getRemainingDailyQuota());
    for(let n=0;n<quota;n++) {
      const job=request_({action:"next"});
      if(!job.id) break;
      if(!__ALLOW__.includes(job.to)) throw Error("수신 주소가 변경되었습니다. 연결 코드를 다시 발급하세요.");
      MailApp.sendEmail(job.to,job.subject,job.text);
      const ack={action:"sent",id:job.id,lease:job.lease};
      store.setProperty("pending",JSON.stringify(ack));
      request_(ack);
      store.deleteProperty("pending");
    }
  } finally { lock.releaseLock(); }
}
