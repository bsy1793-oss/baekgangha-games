/* ============================================================================
 * onestore-config.js — ONE store ONEplay (원플레이) Web 상품 설정: glass-jelly-drop
 * ----------------------------------------------------------------------------
 *  • 광고 지면 ID(placementId)는 ONEconsole > Apps > (게임) > 수익화 > 인앱 광고
 *    에서 유형(리워드 / 전면)별로 발급 요청한 뒤 아래에 붙여넣습니다(발급 영업일 1일).
 *  • 비어 있으면 광고 기능은 자동으로 꺼지고 게임은 광고 없이 정상 동작합니다.
 *  • sdkVersion 은 공식 릴리즈 노트의 최신 버전(2026-12-31 기준 v1.2.0)을 씁니다.
 * ========================================================================== */
window.ONESTORE_CONFIG = {
  gameId: 'glass-jelly-drop',
  sdkVersion: 'v1.2.0',
  rewardedPlacementId: '',
  interstitialPlacementId: ''
};
