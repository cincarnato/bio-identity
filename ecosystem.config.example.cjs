module.exports = {
	apps: [
		{
			name: 'DRAX SCAFFOLD',
			script: './out/index.js',
			instances: 1,
			env: {
				NODE_ENV: 'production',
				HOST: '0.0.0.0',
				//IDENTITY
				DRAX_JWT_SECRET: '',
				DRAX_JWT_EXPIRATION: '2h',
				DRAX_JWT_ISSUER: 'DRAX SCAFFOLD',
				DRAX_APIKEY_SECRET:'',
				DRAX_DEFAULT_ROLE: 'Operator',
				DRAX_REMEMBER_ME_ENABLED: 'true',
				DRAX_REFRESH_TOKEN_TTL_SECONDS: '2592000',

				//DB
				DRAX_DB_ENGINE: 'mongo', //sqlite or mongo
				DRAX_MONGO_URI: 'mongodb://127.0.0.1:27017/drax-scaffold',
				DRAX_SQLITE_FILE: 'drax.db',

				//APP
				DRAX_PORT: '8080',
				DRAX_BASE_URL: 'http://localhost:9090',

				//MEDIA
				DRAX_MAX_UPLOAD_SIZE: '5000000',
				DRAX_FILE_DIR: 'uploads',
				DRAX_FILE_METADATA: 'true',

				//GOOGLE SSO
				GOOGLE_CLIENT_ID: '',

				//EMAIL (Google)
				EMAIL_TYPE: 'gmail',
				EMAIL_AUTH_USERNAME: 'asdasd@gmail.com',
				EMAIL_AUTH_PASSWORD: 'xxxxxxxx',

				//EMAIL (SMTP)
				//EMAIL_TYPE: 'smtp',
				//EMAIL_HOST: 'xxx.yyy.com',
				//EMAIL_PORT: '465',
				//EMAIL_AUTH_TYPE: 'login',
				//EMAIL_AUTH_USERNAME: '',
				//EMAIL_AUTH_PASSWORD: '',
				//EMAIL_SECURE: 'true',
				//EMAIL_IGNORE_TLS: 'false',
				//EMAIL_RATE_DELTA: '1000',
				//EMAIL_RATE_LIMIT: '10',

				//AI
				AI_PROVIDER: 'OpenAi',
				OPENAI_API_KEY: '',
				OPENAI_MODEL: 'gpt-5.4',
				OPENAI_VISION_MODEL: 'gpt-5.4',

				//RECOVERY
				RECOVERY_ENABLED: 'true',
				RECOVERY_NAME: '',
				RECOVERY_MASTER_PASSWORD: '',
				RECOVERY_MAX_UPLOAD_BYTES: '5368709120'
			}
		}

	]
};
