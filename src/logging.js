export function createVerificationLogger() {
  const events = [];

  return {
    events,
    log(event, details = {}) {
      const entry = {
        event,
        timestamp: new Date().toISOString(),
        ...details
      };
      events.push(entry);
      console.log(JSON.stringify(entry));
      return entry;
    }
  };
}

