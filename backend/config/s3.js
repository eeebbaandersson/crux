const { S3Client, HeadBucketCommand, CreateBucketCommand } = require('@aws-sdk/client-s3');

const s3Client = new S3Client({
    region: process.env.S3_REGION || 'us-east-1',
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false',
    credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
    },
});

const isBucketMissingError = (error) => {
    const statusCode = error?.$metadata?.httpStatusCode;
    return (
        statusCode === 404 ||
        error?.name === 'NotFound' ||
        error?.Code === 'NoSuchBucket'
    );
};

const ensureBucketExists = async () => {
    const bucketName = process.env.S3_BUCKET_NAME;
    if (!bucketName) {
        console.warn('S3_BUCKET_NAME is not set; skipping bucket check.');
        return;
    }

    try {
        await s3Client.send(new HeadBucketCommand({ Bucket: bucketName }));
        console.log(`S3 Bucket "${bucketName}" already exists.`);
    } catch (error) {
        if (!isBucketMissingError(error)) {
            console.error('Could not verify S3 bucket:', error.message);
            return;
        }

        try {
            console.log(`Bucket "${bucketName}" not found. Creating...`);
            await s3Client.send(new CreateBucketCommand({ Bucket: bucketName }));
            console.log(`S3 Bucket "${bucketName}" created successfully.`);
        } catch (createError) {
            console.error('Could not create S3 bucket:', createError.message);
        }
    }
};

module.exports = { s3Client, ensureBucketExists };