// Side-effect module: lets drei's useGLTF (three-stdlib's GLTFLoader) read the
// scrambled previews and hero models (lib/model-codec.ts). Import it from
// every module that loads models with useGLTF.
import { GLTFLoader } from "three-stdlib";
import { installModelDecoder } from "@/lib/model-codec";

installModelDecoder(GLTFLoader);
