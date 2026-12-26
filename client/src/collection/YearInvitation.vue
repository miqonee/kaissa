<script setup lang="ts">
import AppIcon from '../components/AppIcon.vue';
import { useI18n } from '../stores/i18n';
const i18n = useI18n();
defineProps<{ year: number; step: number }>();
const emit = defineEmits<{ show: []; hide: [] }>();
</script>
<template>
  <aside class="invitation" :class="{ resuming: step > 0 }" data-recap aria-labelledby="annual-heading">
    <button
      class="view-year"
      @click="emit('show')"
      aria-haspopup="dialog"
      :title="i18n.locale === 'ru' ? 'Доступны по 10 января' : 'Through January 10'"
    >
      <span class="timepiece"><img src="/collection/v1/clock.webp" alt="" /></span>
      <span class="facts">
        <strong id="annual-heading">{{ i18n.locale === 'ru' ? 'Твои итоги' : 'Your year' }} {{ year }}</strong>
        <span v-if="step > 0"
          >{{ i18n.locale === 'ru' ? 'Карточка' : 'Card' }} {{ step + 1 }}
          {{ i18n.locale === 'ru' ? 'из' : 'of' }} 6</span
        >
        <span v-else>{{ i18n.locale === 'ru' ? 'Доступны по 10 января' : 'Through January 10' }}</span>
      </span>
      <span class="see"
        >{{
          step > 0 ? (i18n.locale === 'ru' ? 'Продолжить' : 'Resume') : i18n.locale === 'ru' ? 'Смотреть' : 'View'
        }}
        <AppIcon name="arrow-right" :size="16"
      /></span>
    </button>
    <button
      class="hide-year"
      :aria-label="i18n.locale === 'ru' ? 'Скрыть приглашение до конца сезона' : 'Dismiss for this season'"
      :title="i18n.locale === 'ru' ? 'Убрать с главной' : 'Hide on home page'"
      @click="emit('hide')"
    >
      <AppIcon name="close" :size="16" />
    </button>
  </aside>
</template>
<style scoped>
.invitation {
  display: flex;
  position: relative;
  min-width: 0;
  align-items: center;
  isolation: isolate;
  border-radius: var(--r-m);
  color: #fff6e5;
  background: radial-gradient(ellipse 66% 210% at 15% 50%, #286043, #163d31 64%, #113329);
  box-shadow:
    inset 0 0 0 1px #8ebe9444,
    var(--shadow-s);
  overflow: hidden;
}
.invitation:before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: -1;
  background: repeating-conic-gradient(#ffe69e0c 0 25%, transparent 0 50%) 0 0/38px 38px;
  mask-image: linear-gradient(100deg, black, transparent 83%);
}
.invitation button {
  min-height: 44px;
  background: transparent;
  border: 0;
  padding: 0;
  gap: 0;
  white-space: normal;
  color: inherit;
  text-align: left;
}
.invitation button:focus-visible {
  outline: 2px solid #ffdf97;
  outline-offset: -3px;
  box-shadow: none;
}
.view-year {
  align-self: stretch;
  flex: 1;
  justify-content: flex-start;
  padding-right: 6px !important;
}
.timepiece {
  width: 93px;
  align-self: stretch;
  position: relative;
  flex: none;
}
.timepiece img {
  position: absolute;
  width: 69px;
  left: 11px;
  top: 50%;
  transform: translateY(-49%) rotate(-5deg);
  filter: drop-shadow(1px 5px 4px #03150f80);
}
.timepiece:before {
  content: '';
  position: absolute;
  left: 3px;
  top: 50%;
  transform: translateY(-50%);
  width: 84px;
  aspect-ratio: 1;
  border: 1px solid #eee09935;
  border-radius: 50%;
  outline: 1px solid #fae7a316;
  outline-offset: 6px;
}
.facts {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  padding: 7px 0;
}
.facts strong {
  font: 700 19px/1.12 var(--font-display);
  letter-spacing: -0.02em;
  color: inherit;
}
.facts > span {
  font-size: 12px;
  font-weight: 400;
  color: #d0dfd5;
  line-height: 1.26;
}
.see {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-left: 28px;
  margin-left: auto;
  font-size: 13px;
  font-weight: 600;
  color: #ffe1a0;
}
.see svg {
  transition: transform 0.19s ease;
}
@media (min-width: 1110px) {
  .invitation {
    width: 409px;
  }
  .resuming .see {
    padding-left: 12px;
  }
}
@media (min-width: 1110px) and (max-width: 1160px) {
  .invitation {
    width: 382px;
  }
  .resuming .see {
    padding-left: 5px;
  }
}
.view-year:hover .see {
  color: #fff4d0;
}
.view-year:hover .see svg {
  transform: translateX(3px);
}
.invitation .hide-year {
  color: #d8e6d9;
  width: 40px;
  flex-shrink: 0;
}
.hide-year:hover {
  color: white;
  background: #ffffff0b;
}
@media (max-width: 1160px) {
  .timepiece {
    width: 80px;
  }
  .timepiece img {
    width: 62px;
    left: 8px;
  }
  .see {
    padding-left: 16px;
  }
  .timepiece:before {
    left: 1px;
    width: 75px;
  }
}
@media (max-width: 1109px) {
  .invitation {
    min-height: 69px;
  }
  .invitation .hide-year {
    width: 44px;
  }
  .timepiece {
    width: 90px;
  }
  .timepiece img {
    width: 70px;
    left: 9px;
  }
  .timepiece:before {
    left: 3px;
    width: 84px;
  }
  .facts strong {
    font-size: 20px;
  }
}
@media (max-width: 450px) {
  .timepiece {
    width: 79px;
  }
  .timepiece img {
    width: 61px;
    left: 8px;
  }
  .timepiece:before {
    left: 1px;
    width: 72px;
  }
  .see {
    padding-left: 8px;
    gap: 4px;
  }
  .facts strong {
    font-size: 18px;
  }
  .facts > span {
    font-size: 11.5px;
  }
}
@media (max-width: 389px) {
  .timepiece {
    width: 64px;
  }
  .timepiece img {
    left: 5px;
    width: 51px;
  }
  .timepiece:before {
    width: 60px;
  }
  .facts strong {
    font-size: 17px;
  }
  .facts > span {
    font-size: 11.5px;
  }
  .see {
    font-size: 12px;
    padding-left: 4px;
  }
}
@media (min-width: 356px) and (max-width: 414px) {
  .resuming .see svg {
    display: none;
  }
  .resuming .see {
    padding-left: 4px;
  }
}
@media (max-width: 355px) {
  .timepiece {
    width: 66px;
  }
  .timepiece img {
    width: 53px;
    left: 6px;
  }
  .timepiece:before {
    left: 0;
    width: 63px;
  }
  .see {
    font-size: 0;
    gap: 0;
    padding: 0;
  }
  .facts strong {
    font-size: 17px;
  }
  .facts > span {
    font-size: 11px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .see svg {
    transition: none;
  }
}
</style>
