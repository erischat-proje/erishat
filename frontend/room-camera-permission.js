(() => {
  'use strict';

  function cameraPermitted(participant) {
    const permission = participant?.permissions;

    if (permission?.canPublish !== true)
      return false;

    const sources = permission.canPublishSources;

    if (!Array.isArray(sources))
      return false;

    return sources.some(source =>
      source === 1 ||
      source === 'CAMERA' ||
      source === 'camera'
    );
  }

  async function waitForPermission(room, valid) {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (!valid()) return false;

      if (cameraPermitted(room.localParticipant))
        return true;

      await new Promise(resolve =>
        setTimeout(resolve, 20)
      );
    }

    return false;
  }

  const exported = {
    cameraPermitted,
    waitForPermission
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    window.LidyaCameraPermission = exported;
  }
})();
