(() => {
  'use strict';

  function createFactory({
    captureModule,
    publisherModule,
    permissionModule,
    apiModule
  }) {

    return function cameraFactory({
      sdk, room, roomId, api, isActive
    }) {

      const cameraAPI = apiModule.createCameraAPI({
        api, roomId
      });

      const capture = captureModule.createCapture({
        sdk
      });

      const publisher = publisherModule.createPublisher({
        sdk,
        room,
        capture,
        isActive,

        authorize: enabled =>
          cameraAPI.authorize(enabled),

        cameraPermitted:
          permissionModule.cameraPermitted,

        waitForPermission: valid =>
          permissionModule.waitForPermission(
            room, valid
          )
      });

      return {
        start: facing => publisher.start(facing),
        stop: () => publisher.stop(),
        switchCamera: () => publisher.switchCamera(),
        state: () => publisher.state(),

        dispose() {
          capture.dispose();
          return publisher.dispose();
        }
      };
    };
  }

  const exported = {createFactory};

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    window.LidyaCameraFactory = exported;
  }
})();
