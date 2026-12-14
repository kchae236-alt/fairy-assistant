// 앱 화면(브라우저 환경)에서 쓰도록 공식 Anthropic SDK를 하나의 파일로 묶는 진입점
import Anthropic from '@anthropic-ai/sdk';
window.Anthropic = Anthropic;
