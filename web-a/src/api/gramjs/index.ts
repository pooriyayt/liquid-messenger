// Redirect Telegram Web A's API layer directly to Liquid Chat's PHP/MySQL transport.
export {
  initApi,
  prepareApiWorker,
  closeApi,
  reconnectApi,
  callApi,
  cancelApiProgress,
  cancelApiProgressMaster,
  callApiLocal,
  handleMethodCallback,
  handleMethodResponse,
  updateFullLocalDb,
  updateLocalDb,
  setShouldEnableDebugLog,
} from '../liquid';
