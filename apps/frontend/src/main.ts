import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { createAppVuetify } from './plugins/vuetify.js';
import { createAppRouter } from './router/index.js';

const pinia = createPinia();

createApp(App).use(pinia).use(createAppRouter(pinia)).use(createAppVuetify()).mount('#app');
