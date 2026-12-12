# Trained Model Directory

ضع ملف الموديل المتدرب من Google Colab هنا:

- **`best_unet_heart.onnx`** ✅ *(الأسرع والمُفضّل — يعمل مباشرة بـ ONNX Runtime بدون الحاجة لـ TensorFlow)*
- أو `best_unet_heart.keras` / `best_unet_heart.h5`

الـ Backend بيكتشف الموديل تلقائياً من المجلد ده (وبيدي أولوية لملف `.onnx`). ولو ضفته والسيرفر شغال، اضغط زر **Reload Model** من الواجهة.
